// =====================================================================
//  MotionCare — 45 шинж чанар (ml/features.py ба lib/server/features.ts-тэй ЯГ ижил)
// =====================================================================
//  Интернэт (утасны hotspot) горимд ESP32 түүхий хэмжилтийн оронд 1.2 сек цонх бүрийн
//  шинж чанарыг өөрөө тооцоолж серверт илгээнэ. Сервер мөн л Random Forest-оор ангилна.
//
//  NumPy float32-ийн тооцооллын дарааллыг (pairwise нийлбэр, percentile-ийн томьёо) давтсан тул
//  45-аас 42 шинж чанар Python-тэй бит түвшинд ижил, FFT-ийн 3 нь ~1e-7 нарийвчлалтай.
//  Шалгалт: firmware/motioncare_c3/test/features_test.cpp (компьютер дээр g++-ээр).
//  (Нэр нь "features.h" биш: системийн <features.h>-тэй давхцахгүйн тулд.)
//
//  Дараалал: [ax, ay, az, gx, gy, gz, |a|] багана бүрт [mean, std, min, max, p25, p75],
//            дараа нь |a| спектрийн [argmax, max, sum].
// =====================================================================
#pragma once
#include <math.h>
#include <stdint.h>
#include <string.h>

#ifndef M_PI
#define M_PI 3.14159265358979323846
#endif

// a*b + c-г нэг FMA заавар болгон нийлүүлбэл бөөрөнхийлөлт өөрчлөгдөнө (ESP32-S3 FPU) → хаана
#pragma GCC push_options
#pragma GCC optimize("fp-contract=off")

namespace mcf {

static const int N_FEATURES = 45;
static const int MAG_STD_INDEX = 37;  // |a|-ийн std — хөдөлгөөнтэй эсэхийг тодорхойлоход
static const int MAX_N = 128;

struct Axes {
  float ax, ay, az, gx, gy, gz;
};

// JSON-оор илгээхэд "%.3f" / "%.2f" болж серверт ирдэг утгатай яг ижил болгоно
// (сургалтын CSV ч ийм нарийвчлалтай). q/1000-ийг double → float: сервер дээрх JSON.parse → fround-тай ижил.
static inline float round3(float v) { return (float)(rint((double)v * 1000.0) / 1000.0); }
static inline float round2(float v) { return (float)(rint((double)v * 100.0) / 100.0); }

// numpy FLOAT_pairwise_sum (n ≤ 128)
static inline float pairwise(const float* a, int n) {
  if (n < 8) {
    float res = 0.0f;
    for (int i = 0; i < n; i++) res = res + a[i];
    return res;
  }
  float r[8];
  for (int j = 0; j < 8; j++) r[j] = a[j];
  int i = 8;
  const int end = n - (n % 8);
  for (; i < end; i += 8)
    for (int j = 0; j < 8; j++) r[j] = r[j] + a[i + j];
  float s01 = r[0] + r[1], s23 = r[2] + r[3], s45 = r[4] + r[5], s67 = r[6] + r[7];
  float lo = s01 + s23, hi = s45 + s67;
  float res = lo + hi;
  for (; i < n; i++) res = res + a[i];
  return res;
}

static inline float sum32(const float* a, int n) { return 0.0f + pairwise(a, n); }
static inline float mean32(const float* a, int n) { return sum32(a, n) / (float)n; }

static inline float std32(const float* a, int n) {
  float m = mean32(a, n);
  float sq[MAX_N];
  for (int i = 0; i < n; i++) {
    float d = a[i] - m;
    sq[i] = d * d;
  }
  return sqrtf(sum32(sq, n) / (float)n);
}

static inline void sortf(float* a, int n) {  // n ≤ 128 → insertion sort хангалттай
  for (int i = 1; i < n; i++) {
    float v = a[i];
    int j = i - 1;
    while (j >= 0 && a[j] > v) { a[j + 1] = a[j]; j--; }
    a[j + 1] = v;
  }
}

// np.percentile(..., method="linear") float32 дээр
static inline float percentile32(const float* sorted, int n, double q) {
  double vi = (n - 1) * q;
  int lo = (int)floor(vi);
  int hi = lo + 1 < n ? lo + 1 : n - 1;
  float t = (float)(vi - lo);
  float a = sorted[lo], b = sorted[hi];
  float d = b - a;
  if (t >= 0.5f) {
    float w = 1.0f - t;
    float dw = d * w;
    return b - dw;
  }
  float dt = d * t;
  return a + dt;
}

// win[0..n-1] (n ≤ MAX_N, ихэвчлэн 60) → out[45]. Оролтыг round3/round2-оор бөөрөнхийлсөн байх ёстой.
static void extract(const Axes* win, int n, float* out) {
  static float cols[7][MAX_N];
  static float sorted[MAX_N];
  static double cosT[MAX_N], sinT[MAX_N];
  static int tableN = 0;

  for (int i = 0; i < n; i++) {
    const Axes& s = win[i];
    cols[0][i] = s.ax; cols[1][i] = s.ay; cols[2][i] = s.az;
    cols[3][i] = s.gx; cols[4][i] = s.gy; cols[5][i] = s.gz;
    float xx = s.ax * s.ax, yy = s.ay * s.ay, zz = s.az * s.az;
    float xy = xx + yy;
    cols[6][i] = sqrtf(xy + zz);  // np.linalg.norm: ((x² + y²) + z²)
  }
  int k = 0;
  for (int c = 0; c < 7; c++) {
    memcpy(sorted, cols[c], sizeof(float) * n);
    sortf(sorted, n);
    out[k++] = mean32(cols[c], n);
    out[k++] = std32(cols[c], n);
    out[k++] = sorted[0];
    out[k++] = sorted[n - 1];
    out[k++] = percentile32(sorted, n, 0.25);
    out[k++] = percentile32(sorted, n, 0.75);
  }

  // spec = |rfft(|a| - mean(|a|))|  (double-оор DFT, үр дүнг float32)
  if (tableN != n) {
    for (int i = 0; i < n; i++) {
      cosT[i] = cos(2.0 * M_PI * i / n);
      sinT[i] = sin(2.0 * M_PI * i / n);
    }
    tableN = n;
  }
  const float* mag = cols[6];
  float m = mean32(mag, n);
  static float spec[MAX_N / 2 + 1];
  int bins = n / 2 + 1, arg = 0;
  for (int b = 0; b < bins; b++) {
    double re = 0, im = 0;
    for (int i = 0, idx = 0; i < n; i++, idx = (idx + b) % n) {
      double d = (double)(float)(mag[i] - m);
      re += d * cosT[idx];
      im -= d * sinT[idx];
    }
    spec[b] = (float)hypot(re, im);
    if (spec[b] > spec[arg]) arg = b;
  }
  out[k++] = (float)arg;
  out[k++] = spec[arg];
  out[k++] = sum32(spec, bins);
}

}  // namespace mcf

#pragma GCC pop_options
