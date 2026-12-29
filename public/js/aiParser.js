/**
 * aiParser.js — 7-City Aware (Tokyo • Kyoto • Osaka • Budapeşte • Viyana • Paris • Lyon) Diary Parser
 * Mode 1: Gemini 4 Hydrogen Interactions API (structured JSON)
 * Mode 2: 100% Offline Turkish Heuristic Parser across Japan & Europe
 */

const CITY_IDS = ['tokyo', 'kyoto', 'osaka', 'budapest', 'vienna', 'paris', 'lyon'];
const CATEGORIES = ['hotel', 'transit', 'landmark', 'shopping', 'market', 'food', 'bar', 'cafe', 'nature'];

const PARSE_SCHEMA = {
  type: 'object',
  properties: {
    entrySummary: { type: 'string', description: 'Günlük notunun kısa Türkçe özeti.' },
    newDistricts: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          cityId: { type: 'string', enum: CITY_IDS },
          name: { type: 'string' },
          jpName: { type: 'string' },
          color: { type: 'string' },
          emoji: { type: 'string' },
          summary: { type: 'string' },
          center: { type: 'array', items: { type: 'number' } },
          zoom: { type: 'integer' },
        },
        required: ['id', 'cityId', 'name', 'color', 'emoji', 'summary', 'center'],
      },
    },
    newPins: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          cityId: { type: 'string', enum: CITY_IDS },
          day: { type: 'integer' },
          districtId: { type: 'string' },
          name: { type: 'string' },
          subtitle: { type: 'string' },
          category: { type: 'string', enum: CATEGORIES },
          lat: { type: 'number' },
          lng: { type: 'number' },
          summary: { type: 'string' },
          hours: { type: 'string' },
          priceLevel: { type: 'string' },
          bookingNote: { type: 'string' },
          howToGetHere: {
            type: 'object',
            properties: {
              summary: { type: 'string' },
              steps: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    mode: { type: 'string', enum: ['walk', 'metro', 'train', 'bus', 'transfer'] },
                    lineName: { type: 'string' },
                    lineColor: { type: 'string' },
                    from: { type: 'string' },
                    to: { type: 'string' },
                    exit: { type: 'string' },
                    durationMin: { type: 'integer' },
                    note: { type: 'string' },
                  },
                  required: ['mode', 'lineName', 'lineColor', 'from', 'to'],
                },
              },
            },
            required: ['summary', 'steps'],
          },
          highlights: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                type: { type: 'string', enum: ['tax-free', 'discount', 'tip', 'food', 'view'] },
                title: { type: 'string' },
                detail: { type: 'string' },
                brands: { type: 'array', items: { type: 'string' } },
              },
              required: ['type', 'title', 'detail'],
            },
          },
        },
        required: ['id', 'cityId', 'day', 'districtId', 'name', 'category', 'lat', 'lng', 'summary'],
      },
    },
    newRoutes: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          cityId: { type: 'string', enum: CITY_IDS },
          day: { type: 'integer' },
          fromPinId: { type: 'string' },
          toPinId: { type: 'string' },
          mode: { type: 'string', enum: ['walk', 'metro', 'mixed'] },
          lineName: { type: 'string' },
          lineColor: { type: 'string' },
          durationMin: { type: 'integer' },
          fareYen: { type: 'integer' },
          summary: { type: 'string' },
          steps: { type: 'array', items: { type: 'string' } },
        },
        required: ['id', 'cityId', 'day', 'fromPinId', 'toPinId', 'mode', 'lineName', 'lineColor', 'durationMin', 'summary'],
      },
    },
  },
  required: ['entrySummary', 'newDistricts', 'newPins', 'newRoutes'],
};

function extractTextFromInteraction(resp) {
  if (typeof resp?.output_text === 'string' && resp.output_text.trim()) return resp.output_text;
  const steps = resp?.steps || resp?.outputs || [];
  const chunks = [];
  for (const step of steps) {
    if (step?.type === 'model_output' && Array.isArray(step.content)) {
      for (const item of step.content) {
        if (item?.type === 'text' && item.text) chunks.push(item.text);
      }
    } else if (step?.type === 'text' && step.text) {
      chunks.push(step.text);
    }
  }
  return chunks.join('').trim();
}

export async function parseDiaryWithGemini({ rawText, cityId, day, apiKey, currentTrip, serverAvailable }) {
  const city = currentTrip.cities.find((c) => c.id === cityId) || currentTrip.cities[0];
  const cityDistricts = currentTrip.districts.filter((d) => d.cityId === city.id);
  const cityPins = currentTrip.pins.filter((p) => p.cityId === city.id);

  const systemInstruction = `Sen TabiPin adlı 7 şehirli (Tokyo, Kyoto, Osaka, Budapeşte, Viyana, Paris, Lyon) akıllı seyahat rehberi motorusun.
Kullanıcının serbest Türkçe günlük notunu yapılandırılmış harita pinlerine, semtlere, gerçekçi metro/tramvay/tren aktarma rotalarına ve vergi iadesi (Tax-Free)/indirim/yeme-içme/saat kartlarına dönüştür.

Kurallar:
1. Aktif Şehir: ${city.name} (cityId: "${city.id}"). Tüm yeni semt, pin ve rotalarda cityId="${city.id}" kullan (not açıkça başka bir şehirden bahsetmiyorsa).
2. Bu şehirdeki mevcut semtler: ${cityDistricts.map((d) => `${d.id} (${d.name})`).join(', ')}. Yer bu semtlerden birindeyse aynı districtId'yi kullan; yeni bir semt geçiyorsa newDistricts içine ekle.
3. Gerçek enlem/boylam (lat, lng) ve gerçek hat renkleri kullan:
   - Tokyo: Ginza #FF9500, Marunouchi #F62E36, Chiyoda #00BB85, Hanzomon #8F76D6, Yamanote #9ACD32
   - Kyoto: JR #8B5CF6, Bus #10B981 | Osaka: Midosuji #E5171F, JR Loop #F59E0B
   - Budapeşte: M1 #F59E0B, M2 #E5171F, M3 #2563EB, Tram 2 #10B981
   - Viyana: U1 #E5171F, U2 #8B5CF6, U3 #F97316, U4 #16A34A, Tram D #0EA5E9
   - Paris: M1 #F59E0B, M4 #A855F7, M6 #10B981, M12 #16A34A, RER #2563EB
   - Lyon: Metro A #EC4899, Metro B #2563EB, Füniküler F2 #8B5CF6, Tram T1 #0EA5E9
4. Uygun kategori seç: hotel, transit, landmark, shopping, market, food, bar, cafe, nature.
5. Vergi iadesi, indirim, marka, açılış saati, rezervasyon veya yeme-içme detaylarını mutlaka highlights/hours/bookingNote içine koy.
6. ID'ler benzersiz olsun (örn. pin-${Date.now().toString(36)}-1).`;

  const userPrompt = `Şehir: ${city.name} (${city.id}) | Gün: ${day}
Son mevcut pinler:
${cityPins.slice(-5).map((p) => `${p.id}: ${p.name} [${p.districtId}]`).join('\n') || '(yok)'}

Yeni günlük notu:
"""
${rawText}
"""`;

  const payload = {
    model: 'gemini-4-hydrogen',
    system_instruction: systemInstruction,
    input: userPrompt,
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: PARSE_SCHEMA,
    },
  };

  let rawResponse;
  if (serverAvailable) {
    const res = await fetch('./api/gemini-parse', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ apiKey: apiKey || '', payload }),
    });
    const json = await res.json();
    if (!res.ok) throw new Error(json?.error || `Gemini isteği başarısız (${res.status})`);
    rawResponse = json;
  } else {
    const res = await fetch('https://generativelanguage.googleapis.com/v1/interactions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
      body: JSON.stringify(payload),
    });
    const json = await res.json();
    if (!res.ok) throw new Error(json?.error?.message || `Gemini API hatası (${res.status})`);
    rawResponse = json;
  }

  const text = extractTextFromInteraction(rawResponse);
  if (!text) throw new Error('Gemini boş yanıt döndürdü.');
  return JSON.parse(text.replace(/^```json\s*/i, '').replace(/```$/i, '').trim());
}

/**
 * 100% Offline Turkish Heuristic Parser across all 7 cities
 */
const OFFLINE_ZONES = [
  // TOKYO
  {
    cityId: 'tokyo',
    keywords: ['akihabara', 'elektronik', 'anime', 'figür', 'yodobashi', 'retro'],
    district: { id: 'akihabara', cityId: 'tokyo', name: 'Akihabara', jpName: '秋葉原', color: '#6366F1', emoji: '🎮', summary: 'Elektronik, anime figürleri ve retro oyun cenneti.', center: [35.6984, 139.7731], zoom: 15 },
    place: { name: 'Akihabara Electric Town', category: 'shopping', lat: 35.6984, lng: 139.7731, subtitle: 'Elektronik & Anime • Tax-Free' },
    transit: { lineName: 'Ginza / JR Yamanote', lineColor: '#9ACD32', from: 'Otel / Merkez', to: 'Akihabara', durationMin: 16, exit: 'Electric Town Exit' },
  },
  {
    cityId: 'tokyo',
    keywords: ['ueno', 'ameyoko', 'ueno park'],
    district: { id: 'ueno', cityId: 'tokyo', name: 'Ueno & Ameyoko', jpName: '上野', color: '#14B8A6', emoji: '🐼', summary: 'Ueno Parkı, müzeler ve uygun fiyatlı Ameyoko çarşısı.', center: [35.7126, 139.7745], zoom: 15 },
    place: { name: 'Ameyoko Çarşısı & Ueno Park', category: 'market', lat: 35.7104, lng: 139.7746, subtitle: 'Açık Pazar & Park' },
    transit: { lineName: 'Ginza Hattı (Turuncu)', lineColor: '#FF9500', from: 'Tameike-sanno (G06)', to: 'Ueno (G16)', durationMin: 19, exit: 'Çıkış 5B' },
  },
  {
    cityId: 'tokyo',
    keywords: ['odaiba', 'teamlab', 'gundam', 'planets', 'toyosu'],
    district: { id: 'odaiba', cityId: 'tokyo', name: 'Odaiba & Toyosu', jpName: 'お台場・豊洲', color: '#06B6D4', emoji: '🌊', summary: 'teamLab Planets, körfez manzarası ve dev Gundam heykeli.', center: [35.6300, 139.7800], zoom: 14 },
    place: { name: 'teamLab Planets / Odaiba Körfezi', category: 'landmark', lat: 35.6491, lng: 139.7897, subtitle: 'Dijital Sanat & Körfez' },
    transit: { lineName: 'Yurikamome Monoray', lineColor: '#06B6D4', from: 'Shimbashi', to: 'Shin-Toyosu / Daiba', durationMin: 18, exit: 'Kuzey Çıkışı' },
  },
  {
    cityId: 'tokyo',
    keywords: ['shimokitazawa', 'vintage', 'ikinci el'],
    district: { id: 'shimokitazawa', cityId: 'tokyo', name: 'Shimokitazawa', jpName: '下北沢', color: '#D97706', emoji: '🧥', summary: 'Vintage mağazalar, plakçılar ve bağımsız kafeler.', center: [35.6617, 139.6681], zoom: 15 },
    place: { name: 'Shimokitazawa Vintage Sokakları', category: 'shopping', lat: 35.6617, lng: 139.6681, subtitle: 'Vintage & Bağımsız Kafeler' },
    transit: { lineName: 'Keio Inokashira Hattı', lineColor: '#EC4899', from: 'Shibuya', to: 'Shimo-Kitazawa', durationMin: 6, exit: 'East Exit' },
  },
  // KYOTO
  {
    cityId: 'kyoto',
    keywords: ['uji', 'byodoin', 'matcha köyü', 'matcha koyu'],
    district: { id: 'uji', cityId: 'kyoto', name: 'Uji (Matcha Kasabası)', jpName: '宇治', color: '#16A34A', emoji: '🍵', summary: 'Japonya\'nın en ünlü matcha çayı kasabası ve Byodo-in Tapınağı.', center: [34.8893, 135.8077], zoom: 15 },
    place: { name: 'Byodo-in Tapınağı & Uji Matcha Sokağı', category: 'food', lat: 34.8893, lng: 135.8077, subtitle: 'Otantik Matcha & Tapınak' },
    transit: { lineName: 'JR Nara Hattı (Rapid)', lineColor: '#8B5CF6', from: 'Kyoto İstasyonu', to: 'JR Uji İstasyonu', durationMin: 21, exit: 'Güney Çıkışı' },
  },
  {
    cityId: 'kyoto',
    keywords: ['philosopher', 'felsefe', 'ginkakuji', 'nanzenji'],
    district: { id: 'higashiyama-north', cityId: 'kyoto', name: 'Kuzey Higashiyama', jpName: '哲学の道', color: '#EC4899', emoji: '🌸', summary: 'Felsefe Yolu kanalı, Ginkaku-ji ve Nanzen-ji tapınakları.', center: [35.0215, 135.7955], zoom: 15 },
    place: { name: 'Felsefe Yolu (Philosopher\'s Path) & Ginkaku-ji', category: 'nature', lat: 35.0268, lng: 135.7982, subtitle: 'Kanal Yürüyüşü & Zen Bahçesi' },
    transit: { lineName: 'Kyoto City Bus 100 / 5', lineColor: '#10B981', from: 'Kyoto İstasyonu', to: 'Ginkakuji-michi', durationMin: 35, exit: 'Kanal Girişi' },
  },
  // OSAKA
  {
    cityId: 'osaka',
    keywords: ['usj', 'universal', 'nintendo world', 'harry potter'],
    district: { id: 'usj', cityId: 'osaka', name: 'Universal Studios (USJ)', jpName: 'ユニバーサル', color: '#2563EB', emoji: '🎢', summary: 'Super Nintendo World, Harry Potter ve tema parkı.', center: [34.6654, 135.4323], zoom: 15 },
    place: { name: 'Universal Studios Japan & Super Nintendo World', category: 'landmark', lat: 34.6654, lng: 135.4323, subtitle: 'Tema Parkı • Tam Gün' },
    transit: { lineName: 'JR Yumesaki Line', lineColor: '#2563EB', from: 'Osaka (Umeda)', to: 'Universal-City İstasyonu', durationMin: 12, exit: 'CityWalk Çıkışı' },
  },
  {
    cityId: 'osaka',
    keywords: ['nakazakicho', 'kafe mahallesi', 'vintage kafe'],
    district: { id: 'nakazakicho', cityId: 'osaka', name: 'Nakazakicho', jpName: '中崎町', color: '#D97706', emoji: '☕', summary: 'Umeda\'ya 10 dk yürüme mesafesinde ahşap retro kafeler ve butikler.', center: [34.7068, 135.5054], zoom: 16 },
    place: { name: 'Nakazakicho Retro Kafeler & Butikler', category: 'cafe', lat: 34.7068, lng: 135.5054, subtitle: 'Gizli Kafe Mahallesi' },
    transit: { lineName: 'Yürüyüş / Tanimachi Hattı', lineColor: '#8B5CF6', from: 'Umeda / Osaka İst.', to: 'Nakazakicho', durationMin: 10, exit: 'Çıkış 2' },
  },
  // BUDAPEST
  {
    cityId: 'budapest',
    keywords: ['szechenyi', 'széchenyi', 'termal', 'hamam', 'kaplıca'],
    district: { id: 'bp-park', cityId: 'budapest', name: 'City Park & Termal', jpName: 'Városliget', color: '#059669', emoji: '♨️', summary: 'Széchenyi Termal Banyosu, Hősök tere ve park.', center: [47.5186, 19.0823], zoom: 15 },
    place: { name: 'Széchenyi Termal Banyosu', category: 'landmark', lat: 47.5186, lng: 19.0823, subtitle: 'Tarihi Açık Hava Termal Havuzu' },
    transit: { lineName: 'M1 Sarı Metro', lineColor: '#F59E0B', from: 'Deák Ferenc tér', to: 'Széchenyi fürdő', durationMin: 10, exit: 'Park Çıkışı' },
  },
  // VIENNA
  {
    cityId: 'vienna',
    keywords: ['schönbrunn', 'schonbrunn', 'prater', 'naschmarkt'],
    district: { id: 'vie-mariahilf', cityId: 'vienna', name: 'Mariahilf & Çevre', jpName: 'Mariahilf', color: '#2563EB', emoji: '🏰', summary: 'Naschmarkt, Mariahilfer Straße ve Schönbrunn hattı.', center: [48.1987, 16.3635], zoom: 15 },
    place: { name: 'Naschmarkt / Schönbrunn Hattı', category: 'market', lat: 48.1987, lng: 16.3635, subtitle: 'Viyana Pazarı & Saray Hattı' },
    transit: { lineName: 'U4 Yeşil Metro', lineColor: '#16A34A', from: 'Karlsplatz', to: 'Kettenbrückengasse / Schönbrunn', durationMin: 10, exit: 'Ana Çıkış' },
  },
  // PARIS
  {
    cityId: 'paris',
    keywords: ['galeries lafayette', 'lafayette', 'printemps', 'haussmann'],
    district: { id: 'par-louvre', cityId: 'paris', name: 'Opéra & Haussmann', jpName: 'Opéra', color: '#C54027', emoji: '🛍️', summary: 'Galeries Lafayette kubbesi, teras manzarası ve Détaxe alışverişi.', center: [48.8738, 2.3320], zoom: 15 },
    place: { name: 'Galeries Lafayette Haussmann', category: 'shopping', lat: 48.8738, lng: 2.3320, subtitle: 'Ücretsiz Teras & Détaxe Alışveriş' },
    transit: { lineName: 'Metro 7 / 9', lineColor: '#EC4899', from: 'Merkez', to: 'Chaussée d\'Antin – La Fayette', durationMin: 10, exit: 'Lafayette Çıkışı' },
  },
  // LYON
  {
    cityId: 'lyon',
    keywords: ['paul bocuse', 'halles', 'les halles'],
    district: { id: 'lyo-presquile', cityId: 'lyon', name: 'Presqu\'île & Halles', jpName: 'Part-Dieu', color: '#D97706', emoji: '🧀', summary: 'Les Halles de Lyon Paul Bocuse gurme kapalı pazarı.', center: [45.7634, 4.8505], zoom: 15 },
    place: { name: 'Les Halles de Lyon Paul Bocuse', category: 'market', lat: 45.7634, lng: 4.8505, subtitle: 'Gurme Kapalı Pazar • Peynir & Tatlı' },
    transit: { lineName: 'Tramvay T1 / Yürüyüş', lineColor: '#0EA5E9', from: 'Presqu\'île', to: 'Palais de Justice / Halles', durationMin: 10, exit: 'Ana Giriş' },
  },
];

function detectLocalCategory(lower) {
  if (lower.includes('otel') || lower.includes('hotel') || lower.includes('airbnb')) return 'hotel';
  if (lower.includes('bar') || lower.includes('kokteyl') || lower.includes('bira') || lower.includes('pub') || lower.includes('ruin')) return 'bar';
  if (lower.includes('kafe') || lower.includes('kahve') || lower.includes('matcha') || lower.includes('tatlı') || lower.includes('kruvasan') || lower.includes('pastane')) return 'cafe';
  if (lower.includes('market') || lower.includes('konbini') || lower.includes('7-eleven') || lower.includes('pazar') || lower.includes('halles')) return 'market';
  if (lower.includes('avm') || lower.includes('tax') || lower.includes('vergi') || lower.includes('mağaza') || lower.includes('alışveriş') || lower.includes('outlet')) return 'shopping';
  if (lower.includes('ramen') || lower.includes('sushi') || lower.includes('restoran') || lower.includes('yemek') || lower.includes('yedik') || lower.includes('burger') || lower.includes('pizza') || lower.includes('bouchon') || lower.includes('şnitzel')) return 'food';
  if (lower.includes('park') || lower.includes('bahçe') || lower.includes('nehir') || lower.includes('piknik')) return 'nature';
  if (lower.includes('istasyon') || lower.includes('metro') || lower.includes('tren') || lower.includes('gar')) return 'transit';
  return 'landmark';
}

export function parseDiaryLocally({ rawText, cityId, day, currentTrip }) {
  const lower = rawText.toLocaleLowerCase('tr-TR');
  const ts = Date.now().toString(36);
  const existingDistIds = new Set(currentTrip.districts.map((d) => d.id));
  const cityDistricts = currentTrip.districts.filter((d) => d.cityId === cityId);
  const cityPins = currentTrip.pins.filter((p) => p.cityId === cityId);
  const lastCityPin = cityPins[cityPins.length - 1] || null;
  const cityObj = currentTrip.cities.find((c) => c.id === cityId) || currentTrip.cities[0];

  const newDistricts = [];
  const newPins = [];
  const newRoutes = [];

  const highlights = [];
  if (lower.includes('vergi') || lower.includes('tax') || lower.includes('tax-free') || lower.includes('détaxe') || lower.includes('detaxe')) {
    highlights.push({
      type: 'tax-free',
      title: 'Vergi İadesi (Tax-Free)',
      detail: 'Günlük notunda belirtilen vergi iadesi avantajı — pasaportunu yanında bulundur.',
    });
  }
  if (lower.includes('indirim') || lower.includes('ucuz') || lower.includes('kampanya') || lower.includes('%')) {
    const brands = [];
    for (const b of ['Uniqlo', 'GU', 'Nike', 'Adidas', 'Onitsuka Tiger', 'Don Quijote', 'Bic Camera', 'Yodobashi', 'Muji', 'Daimaru', 'Takashimaya', 'ABC-Mart', 'Nintendo', 'Longchamp', 'Zara', 'Sephora']) {
      if (lower.includes(b.toLowerCase())) brands.push(b);
    }
    highlights.push({
      type: 'discount',
      title: 'İndirim / Mağaza Notu',
      detail: rawText.length > 140 ? rawText.slice(0, 140) + '...' : rawText,
      ...(brands.length ? { brands } : {}),
    });
  }
  if (lower.includes('market') || lower.includes('meyve') || lower.includes('ramen') || lower.includes('takoyaki') || lower.includes('matcha') || lower.includes('kahve') || lower.includes('yedik') || lower.includes('kokteyl')) {
    highlights.push({
      type: 'food',
      title: 'Yeme-İçme / Market Notu',
      detail: rawText.length > 140 ? rawText.slice(0, 140) + '...' : rawText,
    });
  }
  if (!highlights.length) {
    highlights.push({ type: 'tip', title: 'Kişisel Günlük Notu', detail: rawText.trim() });
  }

  const matchedExistingDist = cityDistricts.find((d) => lower.includes(d.name.toLowerCase().split(' ')[0]) || lower.includes(d.id));
  const matchedZone = OFFLINE_ZONES.find((z) => z.keywords.some((kw) => lower.includes(kw)));

  const pinId = `pin-${ts}-1`;
  const shortTitle = rawText.split(/[.,\n]/)[0].trim().slice(0, 44) || `${cityObj.name} Yeni Durak`;

  if (matchedZone) {
    const targetCityId = matchedZone.cityId;
    if (!existingDistIds.has(matchedZone.district.id)) {
      newDistricts.push(matchedZone.district);
    }
    newPins.push({
      id: pinId,
      cityId: targetCityId,
      day,
      origin: 'diary',
      districtId: matchedZone.district.id,
      name: matchedZone.place.name,
      subtitle: `${matchedZone.place.subtitle} (Günlüğünden)`,
      category: matchedZone.place.category,
      lat: matchedZone.place.lat,
      lng: matchedZone.place.lng,
      summary: rawText.trim(),
      howToGetHere: {
        summary: `${matchedZone.transit.lineName}: ${matchedZone.transit.from} → ${matchedZone.transit.to} (${matchedZone.transit.durationMin} dk)`,
        steps: [
          {
            mode: 'metro',
            lineName: matchedZone.transit.lineName,
            lineColor: matchedZone.transit.lineColor,
            from: matchedZone.transit.from,
            to: matchedZone.transit.to,
            exit: matchedZone.transit.exit,
            durationMin: matchedZone.transit.durationMin,
            note: 'Çevrimdışı ayrıştırıcı ile eklendi.',
          },
        ],
      },
      highlights,
    });

    const anchorPin = currentTrip.pins.find((p) => p.cityId === targetCityId);
    if (anchorPin) {
      newRoutes.push({
        id: `route-${ts}-1`,
        cityId: targetCityId,
        day,
        fromPinId: anchorPin.id,
        toPinId: pinId,
        mode: 'metro',
        lineName: matchedZone.transit.lineName,
        lineColor: matchedZone.transit.lineColor,
        durationMin: matchedZone.transit.durationMin,
        summary: `${matchedZone.transit.from} → ${matchedZone.transit.to}`,
        steps: [`${matchedZone.transit.lineName} ile ${matchedZone.transit.to} durağına git (${matchedZone.transit.exit}).`],
      });
    }
  } else {
    const targetDist = matchedExistingDist || cityDistricts[0];
    const jitterLat = (Math.random() - 0.5) * 0.002;
    const jitterLng = (Math.random() - 0.5) * 0.002;
    newPins.push({
      id: pinId,
      cityId,
      day,
      origin: 'diary',
      districtId: targetDist.id,
      name: shortTitle,
      subtitle: `${targetDist.name} • Kişisel Günlük Pini`,
      category: detectLocalCategory(lower),
      lat: Number((targetDist.center[0] + jitterLat).toFixed(5)),
      lng: Number((targetDist.center[1] + jitterLng).toFixed(5)),
      summary: rawText.trim(),
      howToGetHere: {
        summary: `${targetDist.name} içinde konumlandı — pin detayından 'Düzenle' ile haritadaki yerini tam taşıyabilirsin.`,
        steps: [
          {
            mode: 'walk',
            lineName: 'Yürüyüş',
            lineColor: '#64748B',
            from: lastCityPin ? lastCityPin.name : targetDist.name,
            to: shortTitle,
            durationMin: 6,
            note: 'Çevrimdışı günlük kaydı.',
          },
        ],
      },
      highlights,
    });

    if (lastCityPin) {
      newRoutes.push({
        id: `route-${ts}-1`,
        cityId,
        day,
        fromPinId: lastCityPin.id,
        toPinId: pinId,
        mode: 'walk',
        lineName: 'Geçiş',
        lineColor: '#64748B',
        durationMin: 6,
        summary: `${lastCityPin.name} → ${shortTitle}`,
        steps: [`${lastCityPin.name} noktasından ${shortTitle} durağına geçiş.`],
      });
    }
  }

  return {
    entrySummary: `${newPins.length} yeni durak (${cityObj.name}) haritaya eklendi`,
    newDistricts,
    newPins,
    newRoutes,
  };
}
