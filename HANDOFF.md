# TabiPin — Proje Devir & Devam Özeti (v4)

Bu konuşmada kişisel **TabiPin** akıllı seyahat günlüğü ve %100 çevrimdışı dünya atlası uygulaması üzerinde çalışmaya devam ediyoruz.

## 1. Repo & Canlı Yayın (Tek Kaynak)
- **GitHub Repo:** `https://github.com/aefoxdev/tabipin` (`main` dalı)
- **Canlı PWA URL:** `https://aefoxdev.github.io/tabipin/`
- **Otomatik Deploy:** `.github/workflows/deploy-pages.yml`, `main` dalına her `git push` yapıldığında `public/` klasörünü ~25–30 saniyede otomatik olarak GitHub Pages'e yayınlar.
- **Yerel Geliştirme (opsiyonel):** `python3 server.py 8765`

## 2. Mimari & Çevrimdışı (Offline) Kuralları
- **Sıfır build / sıfır dış CDN:** Tüm kütüphaneler (`Leaflet`, `Tailwind`, `Lucide`) `public/vendor/` altında yereldir.
- **Göreli yollar zorunlu:** Tüm asset, veri (`./data/trip.json`), Service Worker (`./sw.js`) ve harita karo (`./tiles/{z}/{x}/{y}.jpg`) yolları `./` görelidir.
- **Çevrimdışı Haritalar:** `download_offline_tiles.py` ile Esri World Street Map karoları indirilmiştir (`public/tiles/`, `maxNativeZoom: 15`, Z18'e pürüzsüz yakınlaştırma). Toplam **1.155 karo (36.28 MB)** ile **225/225 pin %100 Z15 kapsanır** (Odaiba + Mitsui Outlet Tama + Avrupa Z9–Z10 genel görünüm dahil).
- **Kayıpsız Birleştirme (`store.js`):** Temel `trip.json` ile cihazdaki yerel değişiklikler (`tabipin_user_overlay_v1`: gidildi, favori, pin düzenleme/ekleme, notlar, harcamalar, kurlar) ayrı tutulur; GitHub güncellemesi yerel verileri asla silmez.
- **Senkronizasyon Kuralları:**
  1. Veri değişikliğinde hem `data/trip.json` hem `public/data/trip.json` birebir güncel tutulur ve `trip.updatedAt` ilerletilir.
  2. `public/` HTML/CSS/JS değişikliklerinde `public/sw.js` içindeki `SHELL_CACHE` sürümü artırılır (şu an `tabipin-shell-v6`, karo önbelleği `tabipin-tiles-v3`).

## 3. Mevcut Veri Envanteri (7 Şehir • 35 Semt • 225 Pin • 39 Rota)
- **🗼 Tokyo:** 9 semt, 107 pin, 7 rota (çift Skytree temizlendi, kategori düzeltmeleri + saat/rezervasyon notları)
- **⛩️ Kyoto:** 6 semt, 10 pin, 9 rota
- **🐙 Osaka:** 5 semt, 10 pin, 9 rota
- **🕺 Budapeşte:** 4 semt, 26 pin, 4 rota (+ AB Tax-Free & saatler)
- **🎄 Viyana:** 3 semt, 21 pin, 3 rota (+ AB Tax-Free & saatler)
- **🥐 Paris:** 5 semt, 36 pin, 4 rota (+ Détaxe & saatler)
- **🍷 Lyon:** 3 semt, 15 pin, 3 rota (+ saatler)

## 4. Mevcut Özellikler (v4)
- 7 şehirli seçici, semt/kategori/durum (`⭐ Favori`, `⏳ Gidilmedi`, `✓ Gidildi`) filtreleri ve haritada otomatik **pin kümeleme**
- **Çevrimdışı GPS** ("Konumum" mavi nokta + pinlere anlık mesafe/yürüyüş süresi + **📍 Yakınımda** sıralaması)
- **📅 Gün Gün Plan (Itinerary)** görünümü + havuzdan tek tıkla gün atama
- **Pin Düzenle / Haritadan Konum Taşı** + **➕ Haritadan Hızlı Pin Ekle** + `+ Semt Ekle` + 7 şehirli `Günlük +` (Gemini AI + çevrimdışı ayrıştırıcı)
- **Mobilde harita üstü anlık 7 şehir araması** + **🌙 Gece Modu (Dark Mode)**
- **¥/€ Çevrimdışı Araçlar:** JPY/EUR/TRY kur çevirici, Japonya **5.500¥ Tax-Free %10 hesaplayıcı** ve şehir/seyahat bazlı **Harcama Defteri**
- Google Maps için hem **Mekân Kartı** (`search/?api=1&query=...`) hem **Yol Tarifi** (`dir/?api=1...`) butonları
