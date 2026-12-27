/**
 * Shared configuration for japan-snow-board (Phase 1: Snow Conditions).
 */

export const SCHEMA_VERSION = 1;

/**
 * Staleness threshold in hours. Any source whose fetchedAt is older than this
 * threshold is explicitly marked as「過期」in the UI.
 */
export const STALE_THRESHOLD_HOURS = 6;

export const USER_AGENT =
  "JapanSnowBoardBot/1.0 (+https://github.com/swarchen/japan-snow-board)";

/** Polite minimum delay between requests to the same origin (milliseconds). */
export const DOMAIN_DELAY_MS = 1000;

/** Per-request timeout (milliseconds). */
export const REQUEST_TIMEOUT_MS = 12000;

export const LIVE_DATA_URL =
  "https://raw.githubusercontent.com/swarchen/japan-snow-board/main/data/snow.json";

export const JMA_URLS = {
  latestTime: "https://www.jma.go.jp/bosai/amedas/data/latest_time.txt",
  stationTable: "https://www.jma.go.jp/bosai/amedas/const/amedastable.json",
  mapDataPrefix: "https://www.jma.go.jp/bosai/amedas/data/map/",
  stationPageBase: "https://www.jma.go.jp/bosai/amedas/#amdno=",
};

export const REGIONS = [
  { id: "all", nameZh: "全部" },
  { id: "hokkaido", nameZh: "北海道" },
  { id: "nagano", nameZh: "長野" },
  { id: "niigata", nameZh: "新潟" },
  { id: "tohoku", nameZh: "東北" },
];

export const RESORTS = [
  {
    id: "niseko",
    nameZh: "二世谷（格蘭比羅夫）",
    shortNameZh: "二世谷",
    nameEn: "Niseko",
    region: "hokkaido",
    regionZh: "北海道",
    official: {
      sourceName: "二世谷格蘭比羅夫官方",
      url: "https://www.grand-hirafu.jp/snow/status/",
      parser: "hirafu",
    },
    forecast: {
      sourceName: "Snow-Forecast.com",
      slug: "Niseko",
      url: "https://www.snow-forecast.com/resorts/Niseko/6day/mid",
    },
    amedas: {
      stationId: "16217",
      nameJa: "倶知安",
      nameZh: "俱知安",
      altM: 176,
      distanceKm: 6.1,
    },
  },
  {
    id: "rusutsu",
    nameZh: "留壽都",
    shortNameZh: "留壽都",
    nameEn: "Rusutsu",
    region: "hokkaido",
    regionZh: "北海道",
    official: {
      sourceName: "留壽都度假村官方",
      url: "https://rusutsu.com/snow-and-weather-report/",
      auxUrl:
        "https://rusutsu.com/assets/partial/ajax/trail-and-lift/get-front.php",
      auxDisplayUrl: "https://rusutsu.com/lift-and-trail-status/",
      parser: "rusutsu",
    },
    forecast: {
      sourceName: "Snow-Forecast.com",
      slug: "RusutsuResort",
      url: "https://www.snow-forecast.com/resorts/RusutsuResort/6day/mid",
    },
    amedas: {
      stationId: "16286",
      nameJa: "喜茂別",
      nameZh: "喜茂別",
      altM: 263,
      distanceKm: 6.2,
    },
  },
  {
    id: "furano",
    nameZh: "富良野",
    shortNameZh: "富良野",
    nameEn: "Furano",
    region: "hokkaido",
    regionZh: "北海道",
    official: {
      sourceName: "富良野滑雪場官方（王子大飯店）",
      url: "https://www.princehotels.co.jp/ski/furano/winter/coursemap/",
      parser: "prince",
    },
    forecast: {
      sourceName: "Snow-Forecast.com",
      slug: "Furano",
      url: "https://www.snow-forecast.com/resorts/Furano/6day/mid",
    },
    amedas: {
      stationId: "12626",
      nameJa: "富良野",
      nameZh: "富良野",
      altM: 173,
      distanceKm: 3.4,
    },
  },
  {
    id: "hakuba",
    nameZh: "白馬（八方尾根）",
    shortNameZh: "白馬",
    nameEn: "Hakuba",
    region: "nagano",
    regionZh: "長野",
    official: {
      sourceName: "Hakuba Valley 官方（八方尾根）",
      url: "https://www.hakubavalley.com/weather/detail_happo/",
      parser: "hakuba",
    },
    forecast: {
      sourceName: "Snow-Forecast.com",
      slug: "Happo-One",
      url: "https://www.snow-forecast.com/resorts/Happo-One/6day/mid",
    },
    amedas: {
      stationId: "48141",
      nameJa: "白馬",
      nameZh: "白馬",
      altM: 701,
      distanceKm: 2.2,
    },
  },
  {
    id: "nozawa",
    nameZh: "野澤溫泉",
    shortNameZh: "野澤溫泉",
    nameEn: "Nozawa Onsen",
    region: "nagano",
    regionZh: "長野",
    official: {
      sourceName: "野澤溫泉滑雪場官方",
      url: "https://nozawaski.com/winter/course/",
      parser: "nozawa",
    },
    forecast: {
      sourceName: "Snow-Forecast.com",
      slug: "Nozawa-Onsen",
      url: "https://www.snow-forecast.com/resorts/Nozawa-Onsen/6day/mid",
    },
    amedas: {
      stationId: "48031",
      nameJa: "野沢温泉",
      nameZh: "野澤溫泉",
      altM: 576,
      distanceKm: 1.5,
    },
  },
  {
    id: "shiga",
    nameZh: "志賀高原",
    shortNameZh: "志賀高原",
    nameEn: "Shiga Kogen",
    region: "nagano",
    regionZh: "長野",
    official: {
      sourceName: "志賀高原索道協會官方",
      url: "https://www.shigakogen-ski.or.jp/lift/index.php",
      parser: "shiga",
    },
    forecast: {
      sourceName: "Snow-Forecast.com",
      slug: "Shiga-Kogen-Yakebitaiyama",
      url: "https://www.snow-forecast.com/resorts/Shiga-Kogen-Yakebitaiyama/6day/mid",
    },
    amedas: {
      stationId: "42121",
      nameJa: "草津",
      nameZh: "草津",
      altM: 1224,
      distanceKm: 14.5,
    },
  },
  {
    id: "naeba",
    nameZh: "苗場",
    shortNameZh: "苗場",
    nameEn: "Naeba",
    region: "niigata",
    regionZh: "新潟",
    official: {
      sourceName: "苗場滑雪場官方（王子大飯店）",
      url: "https://www.princehotels.co.jp/ski/naeba/winter/coursemap/",
      parser: "prince",
    },
    forecast: {
      sourceName: "Snow-Forecast.com",
      slug: "Naeba",
      url: "https://www.snow-forecast.com/resorts/Naeba/6day/mid",
    },
    amedas: {
      stationId: "54841",
      nameJa: "湯沢",
      nameZh: "湯澤",
      altM: 332,
      distanceKm: 16.8,
    },
  },
  {
    id: "gala",
    nameZh: "湯澤 GALA",
    shortNameZh: "湯澤 GALA",
    nameEn: "GALA Yuzawa",
    region: "niigata",
    regionZh: "新潟",
    official: {
      sourceName: "GALA 湯澤官方",
      url: "https://gala.co.jp/winter/",
      auxUrl: "https://gala.co.jp/winter/gelande/",
      auxDisplayUrl: "https://gala.co.jp/winter/gelande/",
      parser: "gala",
    },
    forecast: {
      sourceName: "Snow-Forecast.com",
      slug: "Gala-Yuzawa",
      url: "https://www.snow-forecast.com/resorts/Gala-Yuzawa/6day/mid",
    },
    amedas: {
      stationId: "54841",
      nameJa: "湯沢",
      nameZh: "湯澤",
      altM: 332,
      distanceKm: 1.4,
    },
  },
  {
    id: "myoko",
    nameZh: "妙高（赤倉溫泉）",
    shortNameZh: "妙高",
    nameEn: "Myoko (Akakura)",
    region: "niigata",
    regionZh: "新潟",
    official: {
      sourceName: "赤倉溫泉滑雪場官方",
      url: "https://akakura-ski.com/gelande/",
      parser: "akakura",
    },
    forecast: {
      sourceName: "Snow-Forecast.com",
      slug: "Akakura-Shin-Akakura",
      url: "https://www.snow-forecast.com/resorts/Akakura-Shin-Akakura/6day/mid",
    },
    amedas: {
      stationId: "54816",
      nameJa: "関山",
      nameZh: "關山",
      altM: 349,
      distanceKm: 6.4,
    },
  },
  {
    id: "zao",
    nameZh: "藏王溫泉",
    shortNameZh: "藏王溫泉",
    nameEn: "Zao Onsen",
    region: "tohoku",
    regionZh: "東北",
    official: {
      sourceName: "藏王溫泉滑雪場官方",
      url: "https://zaomountainresort.com/ski/",
      parser: "zao",
    },
    forecast: {
      sourceName: "Snow-Forecast.com",
      slug: "Yamagata-Zao-Onsen",
      url: "https://www.snow-forecast.com/resorts/Yamagata-Zao-Onsen/6day/mid",
    },
    amedas: {
      stationId: "35426",
      nameJa: "山形",
      nameZh: "山形",
      altM: 153,
      distanceKm: 10.6,
    },
  },
  {
    id: "appi",
    nameZh: "安比高原",
    shortNameZh: "安比",
    nameEn: "APPI",
    region: "tohoku",
    regionZh: "東北",
    official: {
      sourceName: "安比高原官方",
      url: "https://www.appi.co.jp/snow-mountain-resort/info/",
      parser: "appi",
    },
    forecast: {
      sourceName: "Snow-Forecast.com",
      slug: "Appi-Kogen",
      url: "https://www.snow-forecast.com/resorts/Appi-Kogen/6day/mid",
    },
    amedas: {
      stationId: "33226",
      nameJa: "岩手松尾",
      nameZh: "岩手松尾",
      altM: 272,
      distanceKm: 9.8,
    },
  },
];
