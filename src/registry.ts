import { EventEmitter } from 'events';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

import { setAside, writeAtomic, writeDurable } from './storage';

/**
 * Satırda gösterilecek sorun notu.
 *
 * - `crashed`: süreç kendi kendine düştü
 * - `error`: çıktıda hata satırı görüldü, sunucu ayakta olabilir
 * - `unresponsive`: süreç var ama port cevap vermiyor
 */
export type ProjectIssue = {
    kind: 'crashed' | 'error' | 'unresponsive';
    text: string;
};

/** Bir projenin o andaki durumu. */
export type ProjectState = {
    folderPath: string;
    name: string;
    running: boolean;
    port?: number;
    url?: string;
    startedAt?: number;
    issue?: ProjectIssue;
    /** Çalışırken: çıktının yansıdığı dosya, kayıt klasörüne göre (`output/<windowId>/….log`). */
    output?: string;
};

/** Bir VSCode penceresinin paylaştığı kayıt. */
export type WindowRecord = {
    windowId: string;
    title: string;
    updatedAt: number;
    projects: ProjectState[];
    /** Bu pencerede gerçekten açık olan kök klasörler. Eski sürümlerde yok. */
    roots?: string[];
    /**
     * start/stop/restart dışında anladığı emirler. Eski sürümler bilmediği emri `start` sayar;
     * o yüzden yeni bir emir yalnız onu burada ilan eden katılımcıya gönderilir.
     */
    features?: string[];
    /** Terminallerinin kabuk pid'leri: terminalde çalışan bir Claude oturumunun yerini bulmak için. */
    terminals?: number[];
};

/**
 * İki yol aynı klasör mü (PROTOCOL.md kural 3). Windows'ta harf büyüklüğü ve `/` ile `\` farkı
 * sayılmaz, sondaki ayraç atılır (sürücü kökü hariç): VS Code `c:\…`, uygulama ve Claude Code
 * `C:\…` yazar. Başka yerde yol olduğu gibi karşılaştırılır.
 */
export function samePath(a: string, b: string): boolean {
    return a === b || pathKey(a) === pathKey(b);
}

function pathKey(folderPath: string): string {
    if (process.platform !== 'win32') {
        return folderPath;
    }

    let key = folderPath.replace(/\//g, '\\').toLowerCase();

    while (key.length > 3 && key.endsWith('\\')) {
        key = key.slice(0, -1);
    }

    return key;
}

/**
 * Kaydın sahiplendiği projeler. `roots` yoksa (eski sürüm) kayıt favorileri de
 * kendi projesi gibi yayınlamış olabilir; o yüzden yalnız gerçekten çalışanlar sayılır.
 */
export function ownedProjects(record: WindowRecord): ProjectState[] {
    if (Array.isArray(record.roots)) {
        return record.projects.filter(
            (project) => record.roots?.some((root) => samePath(root, project.folderPath)) || project.running,
        );
    }

    return record.projects.filter((project) => project.running);
}

/**
 * Projenin başka katılımcıdaki yeri: onu çalıştıran, kimse çalıştırmıyorsa kökü olarak açık tutan.
 * İkisi ayrı olabilir (favori bir pencereden başlatılır, projenin kendi penceresi sonra açılır);
 * durum ve düğmeler o zaman çalıştırana aittir. Yalnız ilk sahibe bakmak satırı "durdu" gösterir
 * ve başlat emri ikinci bir sunucu açar.
 */
export function locate(
    peers: WindowRecord[],
    folderPath: string,
): { record: WindowRecord; project: ProjectState } | undefined {
    let owner: { record: WindowRecord; project: ProjectState } | undefined;

    for (const record of peers) {
        const project = ownedProjects(record).find((item) => samePath(item.folderPath, folderPath));

        if (project?.running) {
            return { record, project };
        }

        if (project && !owner) {
            owner = { record, project };
        }
    }

    return owner;
}

/** Başka pencereye gönderilen komut. */
export type RemoteCommand = {
    target: string;
    action: 'start' | 'stop' | 'restart' | 'reveal-claude';
    folderPath: string;
    issuedBy: string;
    issuedAt: number;
    /** `reveal-claude`: öne getirilecek Claude oturumu. */
    sessionId?: string;
    /** `reveal-claude`: oturum bir terminalde çalışıyorsa o terminalin kabuk pid'i. */
    terminalPid?: number;
};

/** Bu sürümün start/stop/restart dışında anladığı emirler (bkz. `WindowRecord.features`). */
export const FEATURES = ['reveal-claude'];

export type Favorite = {
    path: string;
    name: string;
};

const HEARTBEAT_MS = 5000;
const STALE_MS = 20000;
/** Bu kadar eski kayıt süpürülür; katılımcının sunucuları ancak bundan sonra öksüz sayılabilir. */
const DEAD_MS = STALE_MS * 3;
const COMMAND_TTL_MS = 30000;

/**
 * Pencereler arası ortak defter, `~/.pitwall/` (bkz. `sharedDir`): aynı makinedeki her
 * VS Code, Cursor ve Insiders penceresi ile Pitwall uygulaması aynı dizini görür.
 *
 * - `windows/<id>.json` — her pencerenin kendi durumu (kalp atışıyla tazelenir)
 * - `commands/<hedef>__<ts>-<rand>.json` — başka pencereye iş emri
 * - `pids/<id>.json` — pencerenin başlattığı süreçler (öksüz temizliği için)
 * - `favorites.json` — penceresi kapalı olsa da listede duran projeler
 */
export class Registry extends EventEmitter {
    public readonly windowId: string;

    private readonly windowsDir: string;

    private readonly commandsDir: string;

    private readonly favoritesFile: string;

    private readonly pidsDir: string;

    private readonly outputDir: string;

    private readonly watchers: fs.FSWatcher[] = [];

    private heartbeat?: ReturnType<typeof setInterval>;

    private own: WindowRecord;

    private notifyTimer?: ReturnType<typeof setTimeout>;

    /** Gönderilen emir sayısı: aynı milisaniyede aynı hedefe giden iki emir de ayrı dosyaya düşer. */
    private sent = 0;

    public constructor(storageDir: string, title: string) {
        super();

        this.windowId = `${process.pid.toString(36)}-${Date.now().toString(36)}`;
        this.windowsDir = path.join(storageDir, 'windows');
        this.commandsDir = path.join(storageDir, 'commands');
        this.favoritesFile = path.join(storageDir, 'favorites.json');
        this.pidsDir = path.join(storageDir, 'pids');
        this.outputDir = path.join(storageDir, 'output');
        this.own = {
            windowId: this.windowId,
            title,
            updatedAt: Date.now(),
            projects: [],
            roots: [],
            features: FEATURES,
            terminals: [],
        };

        fs.mkdirSync(this.windowsDir, { recursive: true });
        fs.mkdirSync(this.commandsDir, { recursive: true });
        fs.mkdirSync(this.pidsDir, { recursive: true });

        // Önce dinlenir, sonra kayıt yazılır: kaydı gören, emrini hemen bırakabilir.
        this.watch(this.windowsDir, () => this.scheduleNotify());
        this.watch(this.commandsDir, () => this.drainCommands());
        this.watch(storageDir, (file) => {
            if (file === 'favorites.json') {
                this.scheduleNotify();
            }
        });

        this.writeOwn();
        this.sweep();

        // Dosya olayı kaçabilir (izleyici yeni açılmışken bırakılan emir): emirler kalp atışında da okunur.
        this.heartbeat = setInterval(() => {
            this.writeOwn();
            this.drainCommands();
        }, HEARTBEAT_MS);
    }

    /** Bu pencerenin projelerini günceller ve diğer pencerelere duyurur. */
    public publish(projects: ProjectState[], roots: string[]): void {
        this.own = { ...this.own, projects, roots, updatedAt: Date.now() };
        this.writeOwn();
        this.scheduleNotify();
    }

    /** Terminallerin kabuk pid'lerini duyurur. */
    public publishTerminals(pids: number[]): void {
        this.own = { ...this.own, terminals: pids, updatedAt: Date.now() };
        this.writeOwn();
    }

    /** Bu pencere dahil, canlı bütün pencerelerin kayıtları. */
    public readWindows(): WindowRecord[] {
        const now = Date.now();
        const records: WindowRecord[] = [];

        for (const file of this.listJson(this.windowsDir)) {
            const record = readJson<WindowRecord>(path.join(this.windowsDir, file));

            if (!record || !record.windowId) {
                continue;
            }

            if (record.windowId === this.windowId) {
                records.push(this.own);

                continue;
            }

            if (now - record.updatedAt <= STALE_MS) {
                records.push(record);
            }
        }

        if (!records.some((record) => record.windowId === this.windowId)) {
            records.push(this.own);
        }

        return records;
    }

    /** Başka pencerelerin (bu hariç) kayıtları. */
    public readPeers(): WindowRecord[] {
        return this.readWindows().filter((record) => record.windowId !== this.windowId);
    }

    /** Verilen klasörü açık tutan pencereyi bulur. */
    public findWindowFor(folderPath: string): WindowRecord | undefined {
        return this.readPeers().find((record) =>
            ownedProjects(record).some((project) => samePath(project.folderPath, folderPath)),
        );
    }

    /**
     * Klasörü şu an çalıştıran başka katılımcı (VS Code penceresi ya da Pitwall uygulaması).
     * Bu penceredeki bir kök orada çalışıyorsa satır onun durumunu gösterir, düğmeler ona gider.
     */
    public findRunnerFor(folderPath: string): { record: WindowRecord; project: ProjectState } | undefined {
        for (const record of this.readPeers()) {
            const project = record.projects.find((item) => samePath(item.folderPath, folderPath) && item.running);

            if (project) {
                return { record, project };
            }
        }

        return undefined;
    }

    /** Başka pencereye iş emri bırakır. */
    public send(command: Omit<RemoteCommand, 'issuedBy' | 'issuedAt'>): void {
        const payload: RemoteCommand = { ...command, issuedBy: this.windowId, issuedAt: Date.now() };
        // `<rand>`: sabit uzunlukta rastgele kısım başka gönderenlerden, sayaç bizim her emrimizden ayırır.
        const rand = `${Math.random().toString(36).slice(2, 8).padEnd(6, '0')}${(this.sent++).toString(36)}`;
        const file = path.join(this.commandsDir, `${command.target}__${Date.now()}-${rand}.json`);

        try {
            writeAtomic(file, JSON.stringify(payload));
        } catch {
        }
    }

    /**
     * Bu pencerenin çalıştırdığı süreçlerin pid'lerini yazar.
     * Eklenti çökerse `deactivate` koşmaz; bu dosya sayesinde bir sonraki
     * oturum öksüz kalan sunucuları bulup kapatabilir.
     */
    public recordPids(entries: Array<{ path: string; pid: number }>): void {
        const file = path.join(this.pidsDir, `${this.windowId}.json`);

        try {
            if (entries.length === 0) {
                safeUnlink(file);

                return;
            }

            writeAtomic(file, JSON.stringify({ windowId: this.windowId, entries }));
        } catch {
        }
    }

    /**
     * Ölü katılımcıların bıraktığı süreçleri döner ve kayıtlarını siler. Ölü demek ikisi birden:
     * 60 sn'den (süpürme sınırı) taze kaydı yok ve kimliğindeki pid'in süreci de yok (kimlikte
     * pid varsa). Uyuyup uyanan ya da bir süre tıkanan pencere 20 sn'den bayat görünebilir;
     * sunucuları kapatılmaz. Canlı katılımcının kayıtlarına dokunulmaz. Pid'ler yeniden dağıtılır:
     * sistem son açılmadan önce yazılmış dosya hiçbir şey döndürmez, yalnız silinir.
     */
    public takeOrphans(): Array<{ path: string; pid: number }> {
        const now = Date.now();
        const booted = now - os.uptime() * 1000;
        const fresh = new Set<string>();
        const orphans: Array<{ path: string; pid: number }> = [];

        for (const file of this.listJson(this.windowsDir)) {
            const record = readJson<WindowRecord>(path.join(this.windowsDir, file));

            if (record && now - record.updatedAt <= DEAD_MS) {
                fresh.add(record.windowId);
            }
        }

        for (const file of this.listJson(this.pidsDir)) {
            const full = path.join(this.pidsDir, file);
            const record = readJson<{ windowId: string; entries: Array<{ path: string; pid: number }> }>(full);

            if (!record) {
                safeUnlink(full);

                continue;
            }

            const pid = participantPid(record.windowId);

            if (record.windowId === this.windowId || fresh.has(record.windowId) || (pid !== undefined && processAlive(pid))) {
                continue;
            }

            if (writtenAt(full) < booted) {
                safeUnlink(full);

                continue;
            }

            // 0 bizim grubumuz, 1 (`-1`) erişilebilen her süreç olurdu: yalnız gerçek grup liderleri.
            const entries = Array.isArray(record.entries) ? record.entries : [];

            orphans.push(...entries.filter((entry) => Number.isSafeInteger(entry?.pid) && entry.pid > 1));
            safeUnlink(full);
        }

        return orphans;
    }

    public readFavorites(): Favorite[] {
        return readFavoritesFile(this.favoritesFile) ?? [];
    }

    /**
     * Favoriyi ekler ya da çıkarır. Okunamayan ya da çözülemeyen bir `favorites.json`'ın üstüne
     * yazılmaz: önce kenara alınır (`setAside`), alınamazsa hiçbir şey yazılmaz.
     */
    public toggleFavorite(favorite: Favorite): boolean {
        const read = readFavoritesFile(this.favoritesFile);
        const current = read ?? [];
        const exists = current.some((item) => samePath(item.path, favorite.path));
        const next = exists
            ? current.filter((item) => !samePath(item.path, favorite.path))
            : [...current, favorite].sort((a, b) => a.name.localeCompare(b.name, 'tr'));

        if (read === undefined && !setAside(this.favoritesFile)) {
            return exists;
        }

        try {
            writeDurable(this.favoritesFile, JSON.stringify(next, null, 2));
        } catch {
            return exists;
        }

        this.scheduleNotify();

        return !exists;
    }

    public dispose(): void {
        if (this.heartbeat) {
            clearInterval(this.heartbeat);
        }

        for (const watcher of this.watchers) {
            watcher.close();
        }

        safeUnlink(this.ownFile());
        safeUnlink(path.join(this.pidsDir, `${this.windowId}.json`));
        safeRemoveDir(path.join(this.outputDir, this.windowId));
    }

    private ownFile(): string {
        return path.join(this.windowsDir, `${this.windowId}.json`);
    }

    private writeOwn(): void {
        this.own.updatedAt = Date.now();

        try {
            writeAtomic(this.ownFile(), JSON.stringify(this.own));
        } catch {
        }
    }

    /** Ölü pencere kayıtlarını, bayatlamış emirleri ve kaydı kalmamış katılımcıların çıktılarını siler. */
    private sweep(): void {
        const now = Date.now();

        for (const file of this.listJson(this.windowsDir)) {
            const full = path.join(this.windowsDir, file);
            const record = readJson<WindowRecord>(full);

            if (!record || now - record.updatedAt > DEAD_MS) {
                safeUnlink(full);
            }
        }

        for (const file of this.listJson(this.commandsDir)) {
            const full = path.join(this.commandsDir, file);
            const command = readJson<RemoteCommand>(full);

            if (!command || now - command.issuedAt > COMMAND_TTL_MS) {
                safeUnlink(full);
            }
        }

        let owners: string[] = [];

        try {
            owners = fs.readdirSync(this.outputDir);
        } catch {
        }

        for (const owner of owners) {
            if (!fs.existsSync(path.join(this.windowsDir, `${owner}.json`))) {
                safeRemoveDir(path.join(this.outputDir, owner));
            }
        }
    }

    /** Bize gelen emirleri okur, dosyayı siler ve `command` olayını yayar. */
    private drainCommands(): void {
        const now = Date.now();

        for (const file of this.listJson(this.commandsDir)) {
            if (!file.startsWith(`${this.windowId}__`)) {
                continue;
            }

            const full = path.join(this.commandsDir, file);
            const command = readJson<RemoteCommand>(full);

            safeUnlink(full);

            if (command && now - command.issuedAt <= COMMAND_TTL_MS) {
                this.emit('command', command);
            }
        }
    }

    private listJson(dir: string): string[] {
        try {
            return fs.readdirSync(dir).filter((file) => file.endsWith('.json'));
        } catch {
            return [];
        }
    }

    private watch(dir: string, onEvent: (file: string) => void): void {
        try {
            const watcher = fs.watch(dir, (_event, filename) => onEvent(String(filename ?? '')));

            this.watchers.push(watcher);
        } catch {
        }
    }

    /** Dosya olayları salkım hâlinde gelir; tek tazelemeye indirir. */
    private scheduleNotify(): void {
        if (this.notifyTimer) {
            clearTimeout(this.notifyTimer);
        }

        this.notifyTimer = setTimeout(() => {
            this.notifyTimer = undefined;
            this.emit('changed');
        }, 150);
    }
}

/** Katılımcı kimliğindeki pid (`<pid36>-<zaman36>`); kimlikte okunur bir pid yoksa undefined. */
function participantPid(windowId: unknown): number | undefined {
    const match = typeof windowId === 'string' ? /^([0-9a-z]+)-/i.exec(windowId) : null;
    const pid = match ? parseInt(match[1], 36) : NaN;

    return Number.isSafeInteger(pid) && pid > 0 && pid <= 0x7fffffff ? pid : undefined;
}

/** Süreç var mı. Başka kullanıcının süreci (`EPERM`) de var sayılır. */
export function processAlive(pid: number): boolean {
    try {
        process.kill(pid, 0);

        return true;
    } catch (error) {
        return (error as NodeJS.ErrnoException).code === 'EPERM';
    }
}

/** Dosyanın son yazıldığı an; okunamazsa 0 (yani açılıştan önce). */
function writtenAt(file: string): number {
    try {
        return fs.statSync(file).mtimeMs;
    } catch {
        return 0;
    }
}

function readJson<T>(file: string): T | undefined {
    try {
        return JSON.parse(fs.readFileSync(file, 'utf8')) as T;
    } catch {
        return undefined;
    }
}

/**
 * `favorites.json`'daki liste: dosya yoksa boş, okunamıyor ya da bir liste çıkmıyorsa
 * `undefined`. Editörün başa koyduğu bayt sırası işareti listeden sayılmaz.
 */
function readFavoritesFile(file: string): Favorite[] | undefined {
    let text: string;

    try {
        text = fs.readFileSync(file, 'utf8');
    } catch (error) {
        return (error as NodeJS.ErrnoException).code === 'ENOENT' ? [] : undefined;
    }

    try {
        const list: unknown = JSON.parse(text.replace(/^\uFEFF/, ''));

        return Array.isArray(list) ? (list as Favorite[]) : undefined;
    } catch {
        return undefined;
    }
}

function safeRemoveDir(dir: string): void {
    try {
        fs.rmSync(dir, { recursive: true, force: true });
    } catch {
    }
}

function safeUnlink(file: string): void {
    try {
        fs.unlinkSync(file);
    } catch {
    }
}
