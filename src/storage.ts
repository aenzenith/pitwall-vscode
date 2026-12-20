import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

/** Eklentinin Marketplace'te silinmeden önceki kimliği; eski depolama klasörü bu adı taşır. */
export const OLD_EXTENSION_ID = 'aenzenith.pitwall';

/**
 * Pencereler arası ortak kayıt. VS Code'un kendi depolama klasörü yerine burada durur ki
 * Pitwall masaüstü uygulaması, Cursor ve VS Code Insiders da aynı kaydı görsün.
 */
export function sharedDir(): string {
    return path.join(os.homedir(), '.pitwall');
}

/**
 * Favoriler ve Claude "görüldü" kayıtları eski klasörlerden bir kez taşınır: hedefte dosya
 * yoksa, listede ilk bulunan kaynaktan kopyalanır. Hedefteki dosyaya hiç dokunulmaz.
 * Pencere ve pid kayıtları geçicidir, taşınmaz.
 */
export function adoptOldStorage(targetDir: string, sourceDirs: readonly string[]): void {
    for (const file of ['favorites.json', 'claude-seen.json']) {
        const to = path.join(targetDir, file);

        try {
            if (fs.existsSync(to)) {
                continue;
            }

            const from = sourceDirs.map((dir) => path.join(dir, file)).find((candidate) => fs.existsSync(candidate));

            if (from) {
                fs.mkdirSync(targetDir, { recursive: true });
                fs.copyFileSync(from, to);
            }
        } catch {
        }
    }
}

/**
 * Dosyayı önce geçici adla yazıp sonra yerine taşır. Kaydı başka süreçler de okuduğu için
 * yarım yazılmış bir dosya hiç görünmez. Geçici ad `.json` ile bitmez; okuyucular onu atlar.
 * Elektrik kesilirse yeni ad, diske hiç ulaşmamış baytların üstünde kalabilir: birkaç saniyede
 * bir yazılan, kaybı önemsiz kayıtlar içindir.
 */
export function writeAtomic(file: string, content: string): void {
    const temp = `${file}.${process.pid}.tmp`;

    fs.writeFileSync(temp, content, 'utf8');
    fs.renameSync(temp, file);
}

/**
 * `writeAtomic` gibi yazar, ama elektrik kesilirse dosya ya eski ya yeni haliyle kalır, NUL
 * baytlarla dolmaz: geçici dosya yerine taşınmadan önce, klasörü de taşındıktan sonra diske
 * senkronlanır. Seyrek yazılan ve kaybı geri gelmeyen dosyalar içindir; uygulama da aynısını
 * yapar (`registry::write_durable`).
 */
export function writeDurable(file: string, content: string): void {
    const temp = `${file}.${process.pid}.tmp`;

    try {
        const fd = fs.openSync(temp, 'w');

        try {
            fs.writeFileSync(fd, content, 'utf8');
            fs.fsyncSync(fd);
        } finally {
            fs.closeSync(fd);
        }

        fs.renameSync(temp, file);
    } catch (error) {
        try {
            fs.unlinkSync(temp);
        } catch {
        }

        throw error;
    }

    syncFolder(path.dirname(file));
}

/**
 * Klasörü diske senkronlar ki yeni ad da kesintiden sağ çıksın. Windows klasörü dosya gibi
 * açmaz, orada atlanır. Senkronlanamayan klasör olduğu gibi kalır: dosya zaten yerindedir.
 */
function syncFolder(dir: string): void {
    if (process.platform === 'win32') {
        return;
    }

    try {
        const fd = fs.openSync(dir, 'r');

        try {
            fs.fsyncSync(fd);
        } finally {
            fs.closeSync(fd);
        }
    } catch {
    }
}

/**
 * Çözülemeyen bir kaydı, üstüne yazılmadan önce `<dosya>.broken-<ms>` adıyla kenara alır; o ad
 * alınmışsa `-1`, `-2`… eklenir, önceki bir kopya hiç ezilmez. Uygulama da aynı adı verir
 * (`settings::set_aside`). Kenara alınamazsa false: o zaman dosyaya hiçbir şey yazılmaz.
 */
export function setAside(file: string): boolean {
    const stamp = Date.now();

    for (let attempt = 0; attempt < 100; attempt++) {
        const backup = `${file}.broken-${stamp}${attempt === 0 ? '' : `-${attempt}`}`;

        // Sabit bağ var olan bir dosyanın yerine geçmez, hata verir; sonra asıl ad kalkar.
        try {
            fs.linkSync(file, backup);
        } catch (error) {
            if ((error as NodeJS.ErrnoException).code === 'EEXIST') {
                continue;
            }

            // Sabit bağ kurulamayan yerde taşınır, ad boşsa.
            try {
                if (fs.existsSync(backup)) {
                    return false;
                }

                fs.renameSync(file, backup);

                return true;
            } catch {
                return false;
            }
        }

        try {
            fs.unlinkSync(file);

            return true;
        } catch {
            return false;
        }
    }

    return false;
}
