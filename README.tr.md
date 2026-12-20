<div align="center">
  <img src="resources/icon.png" width="112" height="112" alt="">
  <h1>Pitwall for VS Code</h1>
  <p>
    <b>Açık her editör penceresini, dev sunucusunu ve Claude oturumunu tek panelde görürsün.</b>
  </p>
  <p>
    <a href="https://marketplace.visualstudio.com/items?itemName=aenzenith.pitwall-vscode"><b>Kur</b></a> ·
    <a href="https://github.com/aenzenith/pitwall">Masaüstü için Pitwall</a> ·
    <a href="https://pitwall-dev.app/tr/docs/vscode-extension">Kullanım kılavuzu</a>
  </p>
  <sub>Ücretsiz ve açık kaynak · VS Code, Cursor ve VS Code Insiders · Türkçe ve İngilizce</sub>
  <br><br>
  <sub><a href="README.md">English</a></sub>
</div>

<br>

<p align="center">
  <img src="media/panel-dark.png" width="380" alt="Pitwall paneli: bu pencerenin çalışan projesi, favoriler ve diğer pencerelerin projeleri, sunucuları ve Claude işaretleriyle">
</p>

- **Bütün projelerin tek listede:** bu pencerenin klasörleri, favorilerin ve açık diğer
  pencerelerin projeleri burada durur. Satıra tıklayınca o pencere öne gelir.
- **Terminal sekmesi açmadan dev sunucusu:** satırdan ya da durum çubuğundan başlatır, durdurur,
  yeniden başlatırsın (`⌘⌥D` · `Ctrl+Alt+D`). Port doluysa proje boş bir porta geçer, çöken sunucu
  yeniden kalkar.
- **Claude işini bitirince haberin olur:** turuncu nokta, Claude'un bitirdiği ya da seni beklediği
  projeyi gösterir. Claude çalışırken nefes alan bir halka yanar.
- **Uygulamanı açar:** `↗`, `.env` içindeki `APP_URL`'i ya da Laravel projesinde
  `https://<klasör>.test` adresini açar.

Bütün komutlar, ayarlar ve ikonlar [kullanım kılavuzunda](https://pitwall-dev.app/tr/docs/vscode-extension) anlatılır.

## Masaüstü için Pitwall

Eklenti tek başına çalışır. [Pitwall](https://github.com/aenzenith/pitwall) onun macOS, Windows ve
Linux için masaüstü uygulamasıdır: makinedeki bütün Claude Code ve Codex oturumlarını, nerede
açılmış olurlarsa olsunlar izler ve biri seni beklediği an haber verir. İkisi birlikte kuruluysa tek
parça gibi çalışır: editörde başlattığın sunucu uygulamada görünür, uygulamada başlattığın sunucu
da projenin açık olduğu pencerede çalışır.

[Uygulamayı indir](https://github.com/aenzenith/pitwall/releases/latest) ·
[Web sitesi](https://pitwall-dev.app)

## Kurulum

[VS Code Marketplace](https://marketplace.visualstudio.com/items?itemName=aenzenith.pitwall-vscode)
üzerinden kurulur. Cursor'da [releases](https://github.com/aenzenith/pitwall-vscode/releases)
sayfasındaki `.vsix` dosyasını indirip kurarsın:

```bash
code --install-extension pitwall-vscode-<sürüm>.vsix
```

## Gizlilik

Pitwall, Claude Code oturum kayıtlarının yalnız son satırlarını ve çalışan oturumlarının durumunu,
yalnız senin makinende okur. Hiçbir yere bir şey gönderilmez, `~/.claude` içinde hiçbir şey
değiştirilmez.

## Geliştirme

```bash
npm install
npm run typecheck
npm test
```

VS Code'da **F5** ile Extension Development Host açılır.

## Lisans

MIT
