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

## Kurulum
Hazır `.exe` yok; uygulamayı bilgisayarında bir kez derlemen gerekir (Windows 10/11, 64 bit).

**1. Gerekli programlar.** [Node.js](https://nodejs.org) (LTS) ve [Git](https://git-scm.com/download/win) kur. Sonra PowerShell'de Claude Code ve Codex'i kurup ikisine de giriş yap:

```powershell
irm https://claude.ai/install.ps1 | iex
npm install -g @openai/codex
claude   # ilk açılışta giriş yap, sonra /exit
codex    # ilk açılışta giriş yap, sonra çık
```

**2. Projeyi indir** ve paketleri kur:

```powershell
git clone https://github.com/EnesEkici46/ajan-router_v01.git
cd ajan-router_v01
npm install --prefix panel
```

**3. WebView2 dosyalarını** `lib\` klasörüne al:

```powershell
$v = '1.0.4402.50'
Invoke-WebRequest "https://api.nuget.org/v3-flatcontainer/microsoft.web.webview2/$v/microsoft.web.webview2.$v.nupkg" -OutFile webview2.zip
Expand-Archive webview2.zip webview2
New-Item -ItemType Directory lib -Force | Out-Null
Copy-Item webview2\lib\net462\Microsoft.Web.WebView2.Core.dll, webview2\lib\net462\Microsoft.Web.WebView2.Wpf.dll, webview2\runtimes\win-x64\native\WebView2Loader.dll lib
Remove-Item webview2, webview2.zip -Recurse
```

**4. Derle ve aç:**

```powershell
powershell -ExecutionPolicy Bypass -File build.ps1
.\AjanRouter.exe
```

`AjanRouter.exe`, `panel\` klasörüyle aynı yerde kalmalı. Masaüstünden açmak istersen exe'ye sağ tıklayıp bir kısayol oluştur. Sorun çıkarsa `.\AjanRouter.exe --self-test` ile dene.

## Testler
`npm test --prefix panel` (sunucu), `node panel/orkestra-deneme.mjs` (sahte ajanlarla akış), `node panel/arayuz-deneme.mjs` (Edge ile arayüz).

## İletişim
ekicitech404@gmail.com

## Lisans
[MIT](LICENSE)
