# TabiPin — Cloud Devir & Devam Özeti

Bu dosya, herhangi bir Antigravity Cloud / uzak oturumun projeyi tek seferde eksiksiz devralması için hazırlanmıştır.

## 1. Repo & Canlı Yayın (Tek Kaynak)
- **GitHub Repo:** `https://github.com/aefoxdev/tabipin` (`main` dalı)
- **Canlı PWA URL:** `https://aefoxdev.github.io/tabipin/`
- **Otomatik Deploy:** `.github/workflows/deploy-pages.yml`, `main` dalına her `git push` yapıldığında `public/` klasörünü ~25–30 saniyede otomatik olarak GitHub Pages'e yayınlar.
- **Yerel Geliştirme (opsiyonel):** `python3 server.py 8765`

## 2. Mimari & Çevrimdışı (Offline) Kuralları
- **Sıfır build / sıfır dış CDN:** Tüm kütüphaneler (`Leaflet`, `Tailwind`, `Lucide`) `public/vendor/` altında yereldir; `public/index.html` içinde dış CDN linki yoktur.
- **Göreli yollar zorunlu:** GitHub Pages `/tabipin/` alt yolunda çalıştığı için tüm asset, veri (`./data/trip.json`), Service Worker (`./sw.js`) ve harita karo (`./tiles/{z}/{x}/{y}.jpg`) yolları mutlaka `./` göreli olmalıdır.
- **Çevrimdışı Haritalar:** `download_offline_tiles.py` ile Esri World Street Map (İngilizce+Japonca) Z11–Z15 karoları indirilmiştir (`public/tiles/`, `maxNativeZoom: 15`, Z18'e pürüzsüz yakınlaştırma). Toplam **1.114 karo (35.09 MB)** `public/tiles/manifest.json` üzerinden cihaza tek tıkla (şehir bazlı veya tümü) önbelleğe alınır.
- **Dosya & Önbellek Senkronizasyon Kuralları:**
  1. Veri değişikliği yaptığında hem `data/trip.json` hem `public/data/trip.json` dosyalarını birebir güncel tut ve `trip.updatedAt` ISO tarihini mutlaka ilerlet (böylece telefonlardaki `localStorage` otomatik güncellenir).
  2. `public/` içindeki HTML/CSS/JS dosyaları değiştiğinde `public/sw.js` içindeki `SHELL_CACHE` sürümünü artır (şu an `tabipin-shell-v5`, karo önbelleği `tabipin-tiles-v3`).

## 3. Mevcut Veri Envanteri (7 Şehir • 35 Semt • 226 Pin • 25 Rota)
- **Tokyo:** 9 semt, 108 pin (103 yerlik Google Maps listesi + Gün 1: APA Hotel PRIDE Akasaka Kokkaigijidomae → Chiyoda/Otemachi/Hanzomon → Tokyo Skytree → LIFE Market → Sumida Nehir Pikniği; Gün 2: Ginza Hattı → Shibuya Sky → Tax-Free AVM)
- **Kyoto:** 6 semt, 10 pin, 9 rota (detaylı rehber + Shinkansen/JR ipuçları)
- **Osaka:** 5 semt, 10 pin, 9 rota (detaylı rehber + Midosuji/Nankai ipuçları)
- **Budapeşte:** 4 semt, 26 pin (Google Maps listesi + kişisel notlar)
- **Viyana:** 3 semt, 21 pin (Google Maps listesi)
- **Paris:** 5 semt, 36 pin (Google Maps listesi + tüm kişisel notlar)
- **Lyon:** 3 semt, 15 pin (Google Maps listesi)
- Ham Google Maps dışa aktarımları `data/gmaps_imports/` altında, birleştirici betik `build_world_trip.py` içindedir.

## 4. Mevcut Özellikler
- 7 şehirli kaydırılabilir üst seçici, semt filtreleri ve semte tıklayınca haritada odaklanma
- Anlık tüm şehirler arası arama (`Semt, mekân, not ara`) + kategori filtreleri (`Yemek`, `Bar`, `Kafe`, `Alışveriş`, `Gezi`, `Market`, `Otel`)
- Pine tıklayınca: kişisel notlar, Tax-Free / indirimli marka kartları, adım adım metro/aktarma ("şuna bin, şurada in"), Google Maps yol tarifi, hızlı not/indirim ekleme
- Her şehre özel `+ Semt Ekle` (haritadan konum seçmeli) + `Günlük +` (Gemini 4 Hydrogen structured output + çevrimdışı yerel ayrıştırıcı)
- iOS/Android ana ekranı için PNG PWA ikonları (`apple-touch-icon.png`, `icon-192.png`, `icon-512.png`)

## 5. Çalışma Tercihleri
- İletişim dili: doğal, net ve kısa Türkçe.
- Kullanıcı yeni günlük notu, otel, vergi iadesi/indirim bilgisi veya yeni Google Maps liste linki attığında:
  1. Veriyi semt/kategori/ulaşım detaylarıyla `data/trip.json` + `public/data/trip.json` içine (ve yeni şehir geldiyse `download_offline_tiles.py` ile çevrimdışı harita karolarına) ekle.
  2. Değişikliği `aefoxdev/tabipin` reposunun `main` dalına doğrudan commit & push et ki `https://aefoxdev.github.io/tabipin/` ~30 saniyede kullanıcının telefonunda otomatik güncellensin.
