export type Activity = "sitting" | "standing" | "walking" | "running" | "lying" | "fall";

/** MPU6050-ийн нэг хэмжилт. Хурдатгал g-ээр, эргэлт °/s-ээр */
export interface SensorSample {
  /** Unix хугацаа (ms) */
  t: number;
  ax: number;
  ay: number;
  az: number;
  gx: number;
  gy: number;
  gz: number;
}

export interface GpsFix {
  lat: number;
  lng: number;
  /** Нарийвчлал (метр) */
  accuracy?: number;
  t: number;
  /** "phone" = hotspot цацаж буй утас (OwnTracks), "device" = бугуйвч */
  source?: "phone" | "device";
}

export interface IngestPayload {
  deviceId: string;
  samples: SensorSample[];
  gps?: Omit<GpsFix, "t"> & { t?: number };
  battery?: number; // 0–100
  rssi?: number; // dBm
  ip?: string;
}

/**
 * ESP32 дээр тооцоолсон нэг цонхны (1.2 сек) шинж чанар — интернэт (утасны hotspot) горимд
 * түүхий хэмжилтийн оронд илгээнэ: мобайл дата ~15 дахин бага, сервер мөн л Random Forest-оор ангилна.
 */
export interface FeatureWindow {
  /** Цонхны сүүлийн хэмжилтийн хугацаа (төхөөрөмжийн millis → сервер өөрийн цагт шилжүүлнэ) */
  t: number;
  /** Цонхны төгсгөл хүртэлх сүүлийн 75 хэмжилтийн (1.5 сек) |a|-ийн дээд утга, g — уналтын баталгаажуулалтад */
  pk: number;
  /** 45 шинж чанар: float32 little-endian → base64 (180 байт → 240 тэмдэгт) */
  f: string;
  /** 1 = цохилтын (≥2 g) эргэн тойронд нэмж тооцсон цонх */
  ev?: number;
}

/**
 * Вэб самбарт дохио харуулах түүхий хэмжилт (интернэт горимд, хэн нэгэн самбар харж байх үед л илгээнэ).
 * Хэмжилт бүр 6 × int16 little-endian: ax, ay, az (mg = g×1000), gx, gy, gz (0.1 °/s) → base64.
 */
export interface RawBlock {
  /** Сүүлийн хэмжилтийн хугацаа (төхөөрөмжийн millis) */
  t: number;
  /** Хэмжилт хоорондын хугацаа, ms (25 Hz → 40) */
  dt: number;
  d: string;
}

export interface FeatureIngestPayload {
  deviceId: string;
  /** Шинж чанарын хувилбар (lib/server/features.ts ↔ firmware features.h) */
  fv: 1;
  /** Цонхны урт (хэмжилт) — загварын цонхтой таарах ёстой */
  w: number;
  windows: FeatureWindow[];
  /** (Заавал биш) самбарт харуулах түүхий дохио — ангилалд ашиглахгүй */
  rs?: RawBlock;
  /** Дараагийн илгээлт хүртэлх хамгийн урт хугацаа (сек) — онлайн/офлайн тооцоонд */
  iv?: number;
  gps?: Omit<GpsFix, "t"> & { t?: number };
  battery?: number;
  rssi?: number;
  ip?: string;
}

export interface Prediction {
  deviceId: string;
  t: number;
  activity: Activity;
  confidence: number; // 0–1
  scores: Record<Activity, number>;
  model: string;
  latencyMs: number;
  /** ML-ийн "шилжилт" (суух/босох/хэвтэх хөдөлгөөн) магадлал 0–1. 0.5-аас их бол ангиллыг солихгүй */
  transition?: number;
}

export interface Segment {
  activity: Activity;
  start: number;
  end: number;
}

export interface Alert {
  id: string;
  deviceId: string;
  t: number;
  kind: "fall" | "inactivity" | "offline";
  message: string;
  gps?: GpsFix;
  acknowledged: boolean;
}

export interface DeviceStatus {
  deviceId: string;
  name: string;
  online: boolean;
  lastSeen: number;
  battery?: number;
  rssi?: number;
  sampleRateHz: number;
  simulated: boolean;
  ip?: string;
  /** Төхөөрөмжийн илгээх хамгийн урт интервал (ms) — үүнээс 2.5 дахин удаан чимээгүй бол офлайн */
  interval?: number;
}

export interface Snapshot {
  now: number;
  device: DeviceStatus | null;
  current: Prediction | null;
  currentSince: number | null;
  signal: { t: number; mag: number; ax: number; ay: number; az: number }[];
  /** Өнөөдрийн ангилал тус бүрийн хугацаа (ms) */
  today: Record<Activity, number>;
  timeline: Segment[];
  alerts: Alert[];
  gps: GpsFix | null;
}

export interface DeviceResponse {
  ok: true;
  activity: Activity | null;
  label: string | null;
  confidence: number | null;
  alert: boolean;
  /** true = хэн нэгэн самбар харж байна → төхөөрөмж түүхий дохиог 1 сек тутам хамт илгээнэ */
  live?: boolean;
}
