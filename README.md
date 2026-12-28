# TabiPin — Kişisel Çevrimdışı Dünya Atlası

7 şehir (**Tokyo • Kyoto • Osaka • Budapeşte • Viyana • Paris • Lyon**), 35 semt, 226 işaretli mekân ve 1.114 çevrimdışı sokak haritası karosu içeren mobil-öncelikli PWA seyahat rehberi.

## Canlı Adres (Otomatik Yayın)
`main` dalına her `git push` yapıldığında `.github/workflows/deploy-pages.yml` otomatik olarak `public/` klasörünü yayınlar:
- **URL:** https://aefoxdev.github.io/tabipin/

## Proje Yapısı
- `public/` — Canlı yayınlanan statik PWA (sıfır dış CDN, yerel `vendor/` + `tiles/` + `data/trip.json`)
- `data/trip.json` — Ana seyahat veritabanı (`public/data/trip.json` ile senkronize)
- `data/gmaps_imports/` — Google Maps listelerinden çekilmiş ham JSON kayıtları
- `build_world_trip.py` — Google Maps verilerini semt ve kategorilere ayırıp `trip.json` üreten betik
- `download_offline_tiles.py` — Çevrimdışı harita karolarını indiren betik
- `server.py` — Yerel geliştirme sunucusu (`python3 server.py 8765`)

## Herhangi Bir Bilgisayardan Çalışma Akışı
```bash
git clone https://github.com/aefoxdev/tabipin.git
cd tabipin
# Değişiklik yap (ör. yeni günlük / şehir / pin ekle)
git add -A && git commit -m "Yeni gezi notu" && git push
```
Push sonrası ~25 saniyede https://aefoxdev.github.io/tabipin/ otomatik güncellenir.
