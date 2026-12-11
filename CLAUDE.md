# CLAUDE.md: tailpay

Bu dosyayı bu repoda çalışan her Claude Code oturumu okur. Kısa tut, karar değiştikçe güncelle.

## Proje

Solana Mobile (Seeker) için native Android uygulaması. Kullanıcı bir Solana Pay QR'ı okutur; uygulama cüzdandaki token'ları CoinGecko verisiyle (maliyet + risk) sıralar, seçilen token'la **swap + alıcıya tam tutarda USDC transferini tek atomik işlemde, tek MWA imzasıyla** yapar.

CoinGecko × Superteam Long Tail hackathonu, Seeker Mobile track. Teslim: **15 Aralık 2026 23:59 UTC**.

Ayrıntılar: `docs/TECHNICAL.md` (mimari, ödeme akışı, talimat sırası), `docs/TODO.md` (görevler, kesme sırası). Bir göreve başlamadan önce ilgili bölümü oku.

## Repo yapısı

```
app/      Android uygulaması (npx solana-mobile@latest create şablonu)
proxy/    Node + TypeScript proxy (CoinGecko, Jupiter, RPC; key'ler sadece burada)
docs/     TECHNICAL.md, TODO.md, proxy API sözleşmesi
.github/  CI
```

**App şablonu ve dili:** app: expo-kit-minimal, TypeScript, Expo + React Native, Solana Kit, MWA

## Asla yapma

- **Hiçbir key, sır, özel anahtar ya da seed phrase'i** koda, commit'e, log'a, test fixture'ına, issue'ya yazma. Gerçek değerler yalnızca `proxy/.env` (gitignore'da) ve barındırma platformunun gizli değişkenlerinde durur.
- `app/` içine API key koyma. `EXPO_PUBLIC_*` (ya da BuildConfig) değerleri APK'ya gömülür; orada sadece proxy adresi ve bayraklar olur.
- `.env` dosyalarını okuyup içeriğini çıktıya yazma.
- Kullanıcı açıkça istemeden mainnet'e gerçek işlem gönderme. Varsayılan `SIMULATE_ONLY=true`, varsayılan tutar ~0,10 $.
- `main`'e doğrudan push etme. Her iş kendi dalında, PR ile.
- Test atlamak/devre dışı bırakmak için kod yazma.

## Değişmez kurallar (ürün)

- Ödeme tek işlem (istisnalar: iki işlemli yedek ve 2 token'lı bölünmüş ödeme, ikisi de açık uyarı ve onayla): talimat sırası `docs/TECHNICAL.md` → "Talimat sırası" tablosu. Sırayı değiştirme.
- Jupiter: Swap V2 `/build`, ExactIn. `/order` kullanılmaz (özel talimat eklenemiyor).
- İşlem 1232 baytı aşarsa `maxAccounts` 64 → 40 → 30 → 20.
- Kilitli token'lar (SOL, wSOL) önerilmez. SKR de kilitlidir; yalnızca kullanıcı Ayarlar'da "Pay with SKR"ı açarsa harcanabilir (`setSkrSpendable`).
- Öneri gerekçesi her zaman ekranda; karar kullanıcıda.
- CoinGecko verisi gösterilen her ekranda CoinGecko atfı.
- İmzadan önce alıcı ve tutar QR'daki değerle karşılaştırılıp gösterilir.
- Kapsam dışı: Token-2022 / xStock'lar, ExactOut, NFC.

## Proxy

- Uygulama yalnızca proxy ile konuşur (cüzdan hariç, o MWA ile).
- Proxy sadece izinli uçları iletir, işlem imzalamaz, fonlara erişmez.
- Uygulama ↔ proxy veri biçimi `docs/proxy-api.md`'de yazılıdır ve `proxy/src/contract.ts`'teki tiplerle aynıdır. Birini değiştirirsen ikisini birlikte değiştir.
- Önbellek: fiyat saniyeler, havuz/fiat birkaç dakika, Jupiter teklifi ve bakiyeler önbelleksiz.

## Komutlar

- Kök: `npm run install:all` · `npm run doctor` · `npm run dev:proxy` · `npm run dev:app` · `npm run typecheck` · `npm run lint` · `npm test`
- Proxy: `cd proxy && npm install && npm run dev` · typecheck: `npm run typecheck` · lint: `npm run lint` · test: `npm test` · build: `npm run build` · start: `npm start`
- App: `cd app && npm install && npm run dev` · typecheck: `npx tsc --noEmit` · lint: `npm run lint:check` · test: `npm test` · android build: `npm run android:build` (cihaz/emülatör: `npm run android`)
- CI: `.github/workflows/ci.yml` · Release APK: `.github/workflows/release.yml`

## Çalışma şekli

- Dal adları: `feat/...`, `fix/...`, `docs/...`. Küçük PR'lar.
- Commit mesajları kısa, Türkçe ya da İngilizce olabilir.
- Bir `[Açık]` konuyu kararlaştırırsan `docs/TECHNICAL.md`'yi güncelle.
- Görevi alırken `docs/TODO.md`'de yanına adını yaz, bitince işaretle.
- Belirsizlikte tahmin etme, sor.
