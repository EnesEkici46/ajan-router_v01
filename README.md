# <img src="panel/public/ikon.png" alt="" width="48" align="top"> Ajan Router

Claude Code ve Codex'i tek panelden yöneten Windows uygulaması. Mesajına bakıp işi uygun ajana verir; büyük işlerde ikisini ekip olarak çalıştırır.

![Ajan Router ekranı](docs/ekran.png)

*Görüntü örnek verilerle çekilmiştir.*

Windows uygulaması: masaüstündeki **Ajan Router** kısayolu ya da **AjanRouter.exe**. Kendi penceresinde Claude Code ve Codex için görev paneli açılır.

## Nasıl çalışır
- **Otomatik** (varsayılan): Haiku mesajın türüne bakar. Sohbeti kendisi cevaplar, proje sorusunu tek ajan doğrudan proje klasöründe cevaplar, küçük işi tek ajan yapar ve iş onay sorulmadan projene eklenir (**Geri al** ile geri alınır).
- **Ekip**: Claude görevi maddelere ayırır, Codex kendi seçimlerini yazar, dağılımı sen onaylarsın. Her ajan kendi Git kopyasında (`%LOCALAPPDATA%\AjanRouter\calisma`, dal `ajan-router/<zaman>-<ajan>`) çalışır, birbirinin işini inceler ve düzeltir. İş sorunsuz biterse projene onay sorulmadan eklenir; çakışma ya da yarım iş varsa sana sorulur. Ekledikten sonra kopyalar ve birleşen dallar silinir.
- Değişiklik isteyen işler projenin **son commit**'ini görür; kaydedilmemiş dosyalar için panel uyarır ve seçtiğin dosyaları kaydetmeni sağlar.
- Soru ve tek ajanlık işte Claude Sonnet, ekip işinde varsayılan model çalışır; panelden değiştirilebilir. Ajanlara bağlı hesap araçları (MCP) yüklenmez.

## Güvenlik
Ajanlar **salt okunur çalışmaz**: Claude `--permission-mode auto`, Codex `workspace-write` kipinde, onay sormadan çalışır. Soru sorduğunda ajan asıl proje klasöründedir; mesajın değişiklik istiyorsa dosyaları doğrudan değiştirir ve **Geri al** bunu kapsamaz. Yalnız güvendiğin klasörlerde kullan.

## Ekran
- Sol: yeni sohbet, sohbet listesi (arama, tarih), altta Sohbet / Terminaller.
- Orta: sohbet, kartlar (dağılım, ekleme, kaydedilmemiş değişiklik, uzun sohbet), harcama ve yapılanlar listesi.
- Sağ: proje klasörü, Git dalı, değişen dosyalar, Claude modeli, ajanların son durumu.
- Terminaller sayfasında her ajanın **Akış**'ı (ne okuyup ne değiştirdiği) ve kendi **Terminal**'i var.

## Gerekenler
Node.js, giriş yapılmış Claude Code ve Codex, Windows'un WebView2 bileşeni (Windows 11'de kurulu). Proje işi için klasör en az bir commit'i olan bir Git deposu olmalı.

Uygulama `panel\` klasöründeki yerel sunucuyu (yalnız 127.0.0.1) başlatır ve pencere kapanınca terminallerle birlikte kapatır. Bu yüzden exe, `panel\` klasörüyle aynı yerde durmalı. Sohbet geçmişi yalnız bu bilgisayarda tutulur (`%LOCALAPPDATA%\AjanRouter\gecmis.json`).

## Yeniden derleme
1. `panel` klasöründe `npm install`.
2. NuGet `Microsoft.Web.WebView2` paketinden `Microsoft.Web.WebView2.Core.dll`, `Microsoft.Web.WebView2.Wpf.dll` (lib\net462) ve `WebView2Loader.dll` (runtimes\win-x64\native) dosyalarını `lib\` klasörüne koy.
3. Windows PowerShell'de `build.ps1` (ikon: `assets\ikon-v2.ico`). Deneme: `AjanRouter.exe --self-test`.

## Testler
`npm test --prefix panel` (sunucu), `node panel/orkestra-deneme.mjs` (sahte ajanlarla akış), `node panel/arayuz-deneme.mjs` (Edge ile arayüz).

## Lisans
[MIT](LICENSE)
