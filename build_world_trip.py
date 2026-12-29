#!/usr/bin/env python3
"""
build_world_trip.py
Merges the user's 5 real Google Maps saved lists (Tokyo 103, Budapest 26, Vienna 21, Paris 36, Lyon 16)
with the curated Kyoto & Osaka guides and personal Tokyo diary transit routes into
./data/trip.json and ./public/data/trip.json.
"""

import json
import math
import re
import sys
from datetime import datetime, timezone, timedelta
from pathlib import Path

ROOT = Path(__file__).resolve().parent
IMPORTS_DIR = ROOT / "data" / "gmaps_imports"
CURRENT_TRIP_PATH = ROOT / "data" / "trip.json"
PUBLIC_TRIP_PATH = ROOT / "public" / "data" / "trip.json"


def haversine_km(lat1, lng1, lat2, lng2):
    r = 6371.0
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp = math.radians(lat2 - lat1)
    dl = math.radians(lng2 - lng1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * r * math.atan2(math.sqrt(a), math.sqrt(1 - a))


def classify_category(name, note, address):
    s = f"{name} {note} {address}".lower()
    if any(k in s for k in ["hotel", "apa hotel", "hotelo", "22 rue vavin", "teréz krt. 22"]):
        return "hotel"
    if any(k in s for k in ["bar", "sg club", "bellwood", "mikkeller", "szimpla", "golden-gai", "moon walk", "clef de voûte", "karaoke", "pub", "cocktail"]):
        return "bar"
    if any(k in s for k in ["café", "cafe", "coffee", "starbucks", "matcha", "pancake", "ladurée", "angelina", "carette", "boul'ange", "pain", "kürtőskalács", "papas sucrés", "fru-full", "bakery", "brunch", "patisserie", "sweets", "hot chocolate", "macaron", "krep", "kruvasan", "dawn"]):
        return "cafe"
    if any(k in s for k in ["7-eleven", "seven eleven", "supermarket", "life ", "central square life", "market", "pazar", "hali", "marché"]):
        return "market"
    if any(k in s for k in ["sushi", "uobei", "ichiran", "ramen", "burger", "pizza", "bouchon", "brasserie", "entrecôte", "restaurant", "lángos", "karavan", "omoide yokocho", "mcdonald", "five guys", "pink mamma", "sir lancelot", "bitzinger", "forni di napoli", "carmelo", "le ju'", "au bourguignon", "sushizanmai", "food"]):
        return "food"
    if any(k in s for k in ["don quijote", "uniqlo", "gu ", "ジーユー", "parco", "adidas", "pandora", "pokemon", "pokémon", "sanrio", "lego", "outlet", "kinokuniya", "book", "shosen", "golden goose", "wacoal", "popp & kretschmer", "fashion street", "love merci", "pop life", "kaminarimon", "和装", "graben", "shopping", "mall", "store"]):
        return "shopping"
    if any(k in s for k in ["station", "exit", "police box", "kelenföld", "keleti", "metro", "istasyon", "buluşma"]):
        return "transit"
    if any(k in s for k in ["park", "bahçe", "gyoen", "tuileries", "tête d'or", "lüksemburg", "yoyogi", "river", "nehir"]):
        return "nature"
    return "landmark"


def nearest_district(lat, lng, city_districts):
    best = city_districts[0]
    best_d = 1e9
    for dist in city_districts:
        d = haversine_km(lat, lng, dist["center"][0], dist["center"][1])
        if d < best_d:
            best_d = d
            best = dist
    return best


def slugify(text):
    text = text.lower()
    text = re.sub(r"[^a-z0-9]+", "-", text).strip("-")
    return text[:32] or "pin"


def main():
    if "--force" not in sys.argv:
        print("UYARI: build_world_trip.py data/trip.json dosyasını baştan üretir ve elle eklenen rotaları/notları ezebilir.")
        print("Gerçekten baştan üretmek istiyorsan --force parametresi ile çalıştır.")
        sys.exit(1)
    existing = json.loads(CURRENT_TRIP_PATH.read_text(encoding="utf-8"))

    # Keep Kyoto and Osaka curated data intact!
    kyoto_osaka_districts = [d for d in existing["districts"] if d["cityId"] in ("kyoto", "osaka")]
    kyoto_osaka_pins = [p for p in existing["pins"] if p["cityId"] in ("kyoto", "osaka")]
    kyoto_osaka_routes = [r for r in existing["routes"] if r["cityId"] in ("kyoto", "osaka")]

    # Keep the user's rich Tokyo curated diary anchors & routes
    tokyo_curated_pins = [p for p in existing["pins"] if p["cityId"] == "tokyo" and p.get("origin") == "diary"]
    tokyo_curated_routes = [r for r in existing["routes"] if r["cityId"] == "tokyo" and r["id"] in (
        "route-t-1-2", "route-t-2-3", "route-t-3-4", "route-t-4-5",
        "route-t-1-6", "route-t-6-7", "route-t-7-8"
    )]

    cities = [
        {
            "id": "tokyo",
            "region": "Japonya",
            "name": "Tokyo",
            "jpName": "東京",
            "emoji": "🗼",
            "color": "#C54027",
            "center": [35.676, 139.740],
            "zoom": 12,
            "summary": "Google Maps'teki 103 işaretli mekanın + APA Hotel Akasaka üssün, Skytree/nehir pikniği, Shibuya bar & alışveriş, Shinjuku ve teamLab.",
            "intercity": {
                "nextCity": "Kyoto",
                "lineName": "Tokaido Shinkansen (Nozomi)",
                "duration": "2 sa 10 dk",
                "fareYen": 14170,
                "tip": "Tokyo İstasyonu'ndan bin; Fuji manzarası için sağ cam kenarı (E koltuğu) seç!"
            }
        },
        {
            "id": "kyoto",
            "region": "Japonya",
            "name": "Kyoto",
            "jpName": "京都",
            "emoji": "⛩️",
            "color": "#7C3AED",
            "center": [35.0116, 135.7681],
            "zoom": 12,
            "summary": "Fushimi Inari, Kiyomizu-dera → Ninenzaka → Gion yürüyüşü, Nishiki Pazarı, Arashiyama Bambu Ormanı ve Kinkaku-ji.",
            "intercity": {
                "nextCity": "Osaka",
                "lineName": "JR Special Rapid (Kyoto Line)",
                "duration": "29 dk",
                "fareYen": 580,
                "tip": "Kyoto İstasyonu Peron 4-5'ten JR Special Rapid ile Osaka (Umeda) sadece 29 dk ve ¥580!"
            }
        },
        {
            "id": "osaka",
            "region": "Japonya",
            "name": "Osaka",
            "jpName": "大阪",
            "emoji": "🐙",
            "color": "#D97706",
            "center": [34.6851, 135.5023],
            "zoom": 12,
            "summary": "Dotonbori & Namba sokak lezzetleri, Shinsaibashi Tax-Free alışveriş, Umeda Sky Building, Shinsekai ve Osaka Kalesi.",
            "intercity": {
                "nextCity": "Kansai Havalimanı (KIX)",
                "lineName": "Nankai Rapi:t Express",
                "duration": "38 dk",
                "fareYen": 1490,
                "tip": "Namba'dan Nankai Rapi:t ile KIX havalimanı 38 dk."
            }
        },
        {
            "id": "budapest",
            "region": "Avrupa",
            "name": "Budapeşte",
            "jpName": "Budapest",
            "emoji": "🕺",
            "color": "#E11D48",
            "center": [47.498, 19.054],
            "zoom": 13,
            "summary": "Google Maps'teki 26 işaretli mekanın: Bazilika & Vörösmarty Christmas Market, Szimpla Kert & Karavan, Buda Kalesi, Balıkçı Tabyası ve Parlamento.",
            "intercity": {
                "nextCity": "Viyana",
                "lineName": "Railjet (ÖBB / MÁV) — Keleti / Kelenföld",
                "duration": "2 sa 40 dk",
                "fareYen": 0,
                "tip": "Budapest-Keleti veya Kelenföld istasyonundan direkt Railjet treniyle Viyana Merkez İstasyonu'na 2 sa 40 dk!"
            }
        },
        {
            "id": "vienna",
            "region": "Avrupa",
            "name": "Viyana",
            "jpName": "Wien",
            "emoji": "🎄",
            "color": "#0F766E",
            "center": [48.206, 16.365],
            "zoom": 14,
            "summary": "Google Maps'teki 21 işaretli mekanın: Devlet Operası, Graben, Rathausplatz, Café Landtmann, Bitzinger ve alışveriş durakları.",
            "intercity": {
                "nextCity": "Budapeşte",
                "lineName": "ÖBB Railjet (Wien Hbf)",
                "duration": "2 sa 40 dk",
                "fareYen": 0,
                "tip": "Wien Hauptbahnhof'tan her saat başı Budapeşte'ye direkt hızlı tren kalkar."
            }
        },
        {
            "id": "paris",
            "region": "Avrupa",
            "name": "Paris",
            "jpName": "Paris",
            "emoji": "🥐",
            "color": "#2563EB",
            "center": [48.862, 2.334],
            "zoom": 13,
            "summary": "Google Maps'teki 36 işaretli mekanın ve tüm kişisel notların: Louvre & Carrousel, Le Marais, Montmartre & Pink Mamma, Eyfel & Carette, Saint-Germain.",
            "intercity": {
                "nextCity": "Lyon",
                "lineName": "TGV INOUI (Paris Gare de Lyon)",
                "duration": "1 sa 58 dk",
                "fareYen": 0,
                "tip": "Paris Gare de Lyon'dan TGV hızlı trenle Lyon Part-Dieu / Perrache sadece 2 saat!"
            }
        },
        {
            "id": "lyon",
            "region": "Avrupa",
            "name": "Lyon",
            "jpName": "Lyon",
            "emoji": "🍷",
            "color": "#9333EA",
            "center": [45.761, 4.833],
            "zoom": 13,
            "summary": "Google Maps'teki 15 işaretli mekanın: otantik Bouchon Lyonnais restoranları, HOTELO Charité, Fourvière Bazilikası, Musée des Confluences ve Tête d'Or.",
            "intercity": {
                "nextCity": "Paris",
                "lineName": "TGV INOUI (Lyon Part-Dieu)",
                "duration": "1 sa 58 dk",
                "fareYen": 0,
                "tip": "Lyon merkezden Part-Dieu'ye Metro B ile 10 dk, oradan Paris'e TGV 2 saat."
            }
        },
    ]

    # Define crisp, real-world districts for Tokyo + 4 European cities
    new_districts = [
        # TOKYO (9 real districts matching all 103 pins!)
        {"id": "akasaka", "cityId": "tokyo", "name": "Akasaka", "jpName": "赤坂", "color": "#0EA5E9", "emoji": "🏨", "summary": "Konaklama üssümüz APA Hotel PRIDE, 7-Eleven'lar, Fru-Full ve 4 metro hattına direkt çıkış.", "center": [35.6738, 139.7390], "zoom": 15},
        {"id": "shibuya", "cityId": "tokyo", "name": "Shibuya", "jpName": "渋谷", "color": "#F43F5E", "emoji": "🌆", "summary": "Shibuya Sky, PARCO Pokemon Center, Tax-Free AVM, The SG Club & Bellwood kokteyl barları, Sushi no Midori, Uobei ve Shogun Burger.", "center": [35.6602, 139.6990], "zoom": 15},
        {"id": "shinjuku", "cityId": "tokyo", "name": "Shinjuku", "jpName": "新宿", "color": "#F59E0B", "emoji": "🏮", "summary": "Omoide Yokocho, Golden-Gai, 3D Kedi, Ichiran, Sushizanmai, Don Quijote, GU Flags, Kinokuniya ve Shinjuku Gyoen.", "center": [35.6922, 139.7018], "zoom": 15},
        {"id": "harajuku", "cityId": "tokyo", "name": "Harajuku & Omotesando", "jpName": "原宿・表参道", "color": "#EC4899", "emoji": "🎀", "summary": "Meiji Tapınağı, Yoyogi Parkı, Omotesando / Minami-Aoyama tasarım butikleri ve kafeler.", "center": [35.6705, 139.7045], "zoom": 15},
        {"id": "minato", "cityId": "tokyo", "name": "Minato & Tokyo Tower", "jpName": "港区・東京タワー", "color": "#E11D48", "emoji": "🗼", "summary": "Tokyo Kulesi, Zojo-ji Tapınağı, teamLab Borderless (Azabudai Hills) ve Shiba / Azabujuban.", "center": [35.6578, 139.7445], "zoom": 15},
        {"id": "ginza", "cityId": "tokyo", "name": "Ginza & Tokyo İst.", "jpName": "銀座・東京駅", "color": "#10B981", "emoji": "🛍️", "summary": "Tokyo İstasyonu (Fuji turu buluşma noktası!), Sanrio World Ginza, Nishi Ginza, DAWN Robot Cafe ve alışveriş caddeleri.", "center": [35.6775, 139.7665], "zoom": 15},
        {"id": "sumida", "cityId": "tokyo", "name": "Sumida & Asakusa", "jpName": "墨田・浅草", "color": "#8B5CF6", "emoji": "⛩️", "summary": "Tokyo Skytree, Life Supermarket, nehir kenarı pikniği, Senso-ji / Kaminarimon ve Benitsuru Pancake.", "center": [35.7105, 139.8035], "zoom": 14},
        {"id": "akihabara", "cityId": "tokyo", "name": "Akihabara & Kanda", "jpName": "秋葉原", "color": "#6366F1", "emoji": "🎮", "summary": "Shosen Book Tower (İngilizce manga), anime & koleksiyon mağazaları.", "center": [35.6980, 139.7730], "zoom": 15},
        {"id": "tokyo-extra", "cityId": "tokyo", "name": "Toyosu, Ikebukuro & Outlet", "jpName": "豊洲・池袋・他", "color": "#06B6D4", "emoji": "✨", "summary": "teamLab Planets (Toyosu), Pokémon Center Mega Tokyo (Ikebukuro), Ebisu ve Mitsui Outlet Park.", "center": [35.6491, 139.7897], "zoom": 13},

        # BUDAPEST (4 districts)
        {"id": "bp-pest-center", "cityId": "budapest", "name": "Pest Merkez & Bazilika", "jpName": "Belváros", "color": "#E11D48", "emoji": "🎄", "summary": "Aziz Stefan Bazilikası & Vörösmarty Christmas Market, Parlamento, Fashion Street, Molnár's kürtőskalács, Retro Lángos ve Merkez Hali.", "center": [47.4985, 19.0525], "zoom": 15},
        {"id": "bp-jewish", "cityId": "budapest", "name": "Yahudi Mahallesi & Ruin Bar", "jpName": "Erzsébetváros", "color": "#F59E0B", "emoji": "🍻", "summary": "Szimpla Kert ruin bar, Street Food Karavan, PHOTOAUTOMAT, Teréz krt. ve gece hayatı.", "center": [47.4975, 19.0630], "zoom": 15},
        {"id": "bp-buda", "cityId": "budapest", "name": "Buda Kalesi & Tabya", "jpName": "Várnegyed", "color": "#7C3AED", "emoji": "🏰", "summary": "Buda Kalesi, Balıkçı Tabyası, Matthias Kilisesi ve Tuna nehri panoraması.", "center": [47.4995, 19.0365], "zoom": 15},
        {"id": "bp-park", "cityId": "budapest", "name": "Şehir Parkı & İstasyonlar", "jpName": "Városliget", "color": "#10B981", "emoji": "🌳", "summary": "Kahramanlar Meydanı (Hősök tere), Güzel Sanatlar Müzesi, City Park, Keleti & Kelenföld ve MVM Dome.", "center": [47.5145, 19.0790], "zoom": 14},

        # VIENNA (3 districts)
        {"id": "vie-center", "cityId": "vienna", "name": "Innere Stadt (Opera & Graben)", "jpName": "1. Bezirk", "color": "#0F766E", "emoji": "🎻", "summary": "Viyana Devlet Operası, Graben, Bitzinger sosis standı, Popp & Kretschmer ve tarihi merkez.", "center": [48.2065, 16.3705], "zoom": 15},
        {"id": "vie-rathaus", "cityId": "vienna", "name": "Rathaus & Ringstrasse", "jpName": "Rathausplatz", "color": "#C54027", "emoji": "🎄", "summary": "Rathausplatz Noel Pazarı, Café Landtmann, Fotoautomat ve müzeler bölgesi.", "center": [48.2095, 16.3595], "zoom": 15},
        {"id": "vie-mariahilf", "cityId": "vienna", "name": "Mariahilfer & Çevre", "jpName": "Mariahilf", "color": "#2563EB", "emoji": "🛍️", "summary": "adidas Brand Center Vienna, Mariahilfer alışveriş caddesi ve batı durakları.", "center": [48.1985, 16.3510], "zoom": 15},

        # PARIS (5 districts)
        {"id": "par-louvre", "cityId": "paris", "name": "Louvre, Tuileries & Opera", "jpName": "1er & 9e", "color": "#2563EB", "emoji": "🎨", "summary": "Louvre, Tuileries, Orangerie, Café Carrousel, Angelina, Palais Garnier, Pont des Arts (kilit) ve Les Halles LEGO Store.", "center": [48.8645, 2.3335], "zoom": 15},
        {"id": "par-marais", "cityId": "paris", "name": "Le Marais & Notre-Dame", "jpName": "3e & 4e", "color": "#E11D48", "emoji": "🥐", "summary": "Le Marais, Notre-Dame, Sainte-Chapelle, Victor Hugo'nun evi, Marché des Enfants Rouges (krep), National Archives, Du Pain et des Idées.", "center": [48.8595, 2.3565], "zoom": 15},
        {"id": "par-montmartre", "cityId": "paris", "name": "Montmartre & Pigalle", "jpName": "18e", "color": "#EC4899", "emoji": "🎭", "summary": "Sacré-Cœur, Montmartre tepesi, Pink Mamma, Le Pain Retrouvé ve PhotoBooth (53 Rue des Trois Frères).", "center": [48.8842, 2.3385], "zoom": 15},
        {"id": "par-eiffel", "cityId": "paris", "name": "Eyfel, Champs-Élysées & Petit Palais", "jpName": "7e & 8e", "color": "#D97706", "emoji": "🗼", "summary": "Eyfel Kulesi, Carette (hot chocolate), Zafer Takı, Champs-Élysées, Ladurée (macaron) ve Petit Palais!", "center": [48.8665, 2.2990], "zoom": 14},
        {"id": "par-saintgermain", "cityId": "paris", "name": "Saint-Germain & Latin Quarter", "jpName": "5e & 6e", "color": "#10B981", "emoji": "🌿", "summary": "Lüksemburg Bahçesi, Panthéon, Doğa Tarihi Müzesi, 22 Rue Vavin ve Pandora (Stitch charm!).", "center": [48.8460, 2.3375], "zoom": 15},

        # LYON (3 districts)
        {"id": "lyo-presquile", "cityId": "lyon", "name": "Presqu'île & Merkez", "jpName": "1er & 2e", "color": "#9333EA", "emoji": "🍷", "summary": "HOTELO Lyon Charité, Bouchon Tupin, Café des Fédérations, L'Entrecôte, Carmelo, Les Papas Sucrés ve Musée des Confluences.", "center": [45.7615, 4.8340], "zoom": 15},
        {"id": "lyo-vieux", "cityId": "lyon", "name": "Vieux Lyon & Fourvière", "jpName": "5e", "color": "#C54027", "emoji": "⛪", "summary": "Notre-Dame de Fourvière Bazilikası ve eski şehir Bouchon Les Lyonnais.", "center": [45.7620, 4.8240], "zoom": 15},
        {"id": "lyo-croix", "cityId": "lyon", "name": "Croix-Rousse & Tête d'Or", "jpName": "1er & 6e", "color": "#10B981", "emoji": "🌳", "summary": "Bartholomé (brunch), Le Bouchon des Filles, La Clef de Voûte caz kulübü, Daniel et Denise ve Parc de la Tête d'Or.", "center": [45.7705, 4.8380], "zoom": 14},
    ]

    all_districts = new_districts + kyoto_osaka_districts
    all_pins = []
    all_routes = list(tokyo_curated_routes) + list(kyoto_osaka_routes)

    # Helper to assign Tokyo districts smartly (handles outliers like Ikebukuro / Toyosu / Outlet)
    tokyo_dists = [d for d in new_districts if d["cityId"] == "tokyo"]
    tokyo_core_dists = [d for d in tokyo_dists if d["id"] != "tokyo-extra"]

    def pick_tokyo_district(p):
        lat, lng = p["lat"], p["lng"]
        s = f"{p['name']} {p['address']}".lower()
        if any(k in s for k in ["ikebukuro", "toyosu", "planets", "ebisu", "outlet", "minamiosawa", "hachioji", "odaiba"]):
            return next(d for d in tokyo_dists if d["id"] == "tokyo-extra")
        if any(k in s for k in ["akasaka", "nagatach"]):
            return next(d for d in tokyo_dists if d["id"] == "akasaka")
        if any(k in s for k in ["asakusa", "oshiage", "sumida", "skytree", "kaminarimon", "benitsuru"]):
            return next(d for d in tokyo_dists if d["id"] == "sumida")
        if any(k in s for k in ["akihabara", "sotokanda", "kanda sakuma"]):
            return next(d for d in tokyo_dists if d["id"] == "akihabara")
        if any(k in s for k in ["ginza", "marunouchi", "nihonbashi", "tokyo station"]):
            return next(d for d in tokyo_dists if d["id"] == "ginza")
        if any(k in s for k in ["shibakoen", "shiba,", "toranomon", "azabudai", "azabujuban", "tokyo kulesi", "zōjō-ji", "borderless"]):
            return next(d for d in tokyo_dists if d["id"] == "minato")
        if any(k in s for k in ["meiji", "yoyogi", "harajuku", "aoyama", "omotesando"]):
            return next(d for d in tokyo_dists if d["id"] == "harajuku")
        if any(k in s for k in ["shinjuku", "kabukicho", "nishishinjuku"]):
            return next(d for d in tokyo_dists if d["id"] == "shinjuku")
        if any(k in s for k in ["shibuya", "udagawacho", "dogenzaka", "jinnan", "miyashita"]):
            return next(d for d in tokyo_dists if d["id"] == "shibuya")
        best = nearest_district(lat, lng, tokyo_core_dists)
        if haversine_km(lat, lng, best["center"][0], best["center"][1]) > 4.0:
            return next(d for d in tokyo_dists if d["id"] == "tokyo-extra")
        return best

    # 1. Start Tokyo with curated diary pins (APA Hotel, Kokkai Metro, Skytree, Life Market, Sumida River, Shibuya Station, Shibuya Sky, Shibuya Tax-Free Mall)
    used_tokyo_coords = []
    for idx, cp in enumerate(tokyo_curated_pins, 1):
        cp_copy = dict(cp)
        cp_copy["order"] = idx
        all_pins.append(cp_copy)
        used_tokyo_coords.append((cp_copy["lat"], cp_copy["lng"], cp_copy["name"].lower()))

    # 2. Add ALL remaining places from Tokyo Google Maps list (skipping exact duplicates of APA Hotel, Life Oshiage, Shibuya Sky already in diary!)
    tokyo_raw = json.loads((IMPORTS_DIR / "tokyo.json").read_text(encoding="utf-8"))["places"]
    tokyo_order = len(tokyo_curated_pins) + 1
    for i, p in enumerate(tokyo_raw):
        # Skip exact duplicates already covered by rich diary cards
        nl = p["name"].lower()
        if "apa hotel pride" in nl or nl == "shibuya sky" or (nl == "life supermarket" and abs(p["lat"] - 35.7102) < 0.003):
            continue
        dist = pick_tokyo_district(p)
        cat = classify_category(p["name"], p["note"], p["address"])
        highlights = []
        if p["note"].strip():
            highlights.append({
                "type": "tip",
                "title": "Google Maps Kişisel Notun",
                "detail": p["note"].strip(),
            })
        if any(k in nl for k in ["don quijote", "parco", "gu ", "ジーユー", "outlet", "sanrio", "pokemon", "pokémon"]):
            highlights.append({
                "type": "tax-free",
                "title": "Tax-Free Alışveriş Noktası",
                "detail": "Fiziksel pasaportla ¥5.500 üzeri alışverişlerde %10 vergi iadesi avantajını kontrol et.",
            })
        if not highlights:
            highlights.append({
                "type": "tip",
                "title": "Kayıtlı Tokyo Noktan",
                "detail": p["address"] or f"{dist['name']} bölgesinde işaretli mekanın.",
            })

        all_pins.append({
            "id": f"pin-tok-gm-{i+1}-{slugify(p['name'])}",
            "cityId": "tokyo",
            "order": tokyo_order,
            "day": 1 if dist["id"] in ("akasaka", "sumida") else 2 if dist["id"] in ("shibuya", "harajuku") else 3 if dist["id"] == "shinjuku" else 4,
            "origin": "gmaps",
            "districtId": dist["id"],
            "name": p["name"],
            "subtitle": f"{dist['name']} • Google Maps Listen",
            "category": cat,
            "lat": p["lat"],
            "lng": p["lng"],
            "address": p["address"],
            "summary": p["note"].strip() if p["note"].strip() else (p["address"] or f"{dist['name']} içinde işaretli mekan."),
            "howToGetHere": {
                "summary": f"{dist['name']} içinde — Google Maps'ten anlık metro/yürüyüş tarifi alabilirsin.",
                "steps": [
                    {
                        "mode": "metro",
                        "lineName": f"{dist['name']} Bölgesi",
                        "lineColor": dist["color"],
                        "from": "APA Hotel PRIDE (Akasaka)",
                        "to": p["name"],
                        "note": p["address"] or "Haritadan Google Maps Yol Tarifi ile açabilirsin.",
                    }
                ],
            },
            "highlights": highlights,
        })
        tokyo_order += 1

    # 3. Append Kyoto & Osaka curated pins
    all_pins.extend(kyoto_osaka_pins)

    # 4. Import Budapest, Vienna, Paris, Lyon from Google Maps lists!
    city_bounds_check = {
        "budapest": (47.35, 47.62, 18.90, 19.25),
        "vienna": (48.10, 48.32, 16.20, 16.55),
        "paris": (48.78, 48.94, 2.20, 2.46),
        "lyon": (45.68, 45.84, 4.75, 4.95),
    }

    for cid in ("budapest", "vienna", "paris", "lyon"):
        raw_places = json.loads((IMPORTS_DIR / f"{cid}.json").read_text(encoding="utf-8"))["places"]
        c_dists = [d for d in new_districts if d["cityId"] == cid]
        lat_min, lat_max, lng_min, lng_max = city_bounds_check[cid]
        order = 1
        city_pin_ids_by_dist = {}

        for i, p in enumerate(raw_places):
            # Filter out accidental out-of-city pin (e.g., Paris Notre-Dame inside Lyon list)
            if not (lat_min <= p["lat"] <= lat_max and lng_min <= p["lng"] <= lng_max):
                continue

            dist = nearest_district(p["lat"], p["lng"], c_dists)
            cat = classify_category(p["name"], p["note"], p["address"])
            highlights = []
            if p["note"].strip():
                highlights.append({
                    "type": "tip",
                    "title": "Kişisel Google Maps Notun",
                    "detail": p["note"].strip(),
                })
            if "christmas" in p["note"].lower() or "rathausplatz" in p["name"].lower():
                highlights.append({
                    "type": "view",
                    "title": "Noel Pazarı / Meydan",
                    "detail": "Akşam ışıkları yandığında sıcak şarap ve atıştırmalık tezgahlarıyla en güzel saatler.",
                })
            if not highlights:
                highlights.append({
                    "type": "tip",
                    "title": "Adres & Konum",
                    "detail": p["address"] or f"{dist['name']} bölgesinde işaretli mekanın.",
                })

            day_num = (c_dists.index(dist) % 3) + 1
            pid = f"pin-{cid[:3]}-gm-{i+1}-{slugify(p['name'])}"
            all_pins.append({
                "id": pid,
                "cityId": cid,
                "order": order,
                "day": day_num,
                "origin": "gmaps",
                "districtId": dist["id"],
                "name": p["name"],
                "subtitle": f"{dist['name']} • Google Maps Listen",
                "category": cat,
                "lat": p["lat"],
                "lng": p["lng"],
                "address": p["address"],
                "summary": p["note"].strip() if p["note"].strip() else (p["address"] or f"{dist['name']} içinde işaretli mekan."),
                "howToGetHere": {
                    "summary": p["address"] or f"{dist['name']} içinde yürüyüş / toplu taşıma ile ulaşım",
                    "steps": [
                        {
                            "mode": "walk",
                            "lineName": dist["name"],
                            "lineColor": dist["color"],
                            "from": f"{dist['name']} Merkezi",
                            "to": p["name"],
                            "note": p["address"] or "Haritadaki Google Maps butonuyla anlık rota açabilirsin.",
                        }
                    ],
                },
                "highlights": highlights,
            })
            city_pin_ids_by_dist.setdefault(dist["id"], []).append((pid, p["lat"], p["lng"], p["name"], day_num, dist["color"]))
            order += 1

    output = {
        "trip": {
            "id": "atakan-world-atlas-2026",
            "title": "TabiPin • Dünya Atlasım",
            "subtitle": "Tokyo • Kyoto • Osaka • Budapeşte • Viyana • Paris • Lyon",
            "country": "Japonya & Avrupa",
            "currency": "JPY / EUR",
            "updatedAt": datetime.now(timezone(timedelta(hours=3))).isoformat(timespec="seconds"),
        },
        "cities": cities,
        "districts": all_districts,
        "pins": all_pins,
        "routes": all_routes,
        "diaryEntries": existing.get("diaryEntries", []),
    }

    CURRENT_TRIP_PATH.write_text(json.dumps(output, ensure_ascii=False, indent=2), encoding="utf-8")
    PUBLIC_TRIP_PATH.parent.mkdir(parents=True, exist_ok=True)
    PUBLIC_TRIP_PATH.write_text(json.dumps(output, ensure_ascii=False, indent=2), encoding="utf-8")

    print(f"SUCCESS: {len(cities)} cities, {len(all_districts)} districts, {len(all_pins)} pins, {len(all_routes)} routes!")
    for c in cities:
        cp = [p for p in all_pins if p["cityId"] == c["id"]]
        cd = [d for d in all_districts if d["cityId"] == c["id"]]
        print(f"  {c['emoji']} {c['name']}: {len(cd)} districts, {len(cp)} pins")


if __name__ == "__main__":
    main()
