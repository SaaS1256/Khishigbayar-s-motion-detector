// Компьютер дээр шалгах: firmware-ийн mc_features.h нь Python-той ижил шинж чанар гаргаж байгаа эсэх.
//   g++ -O2 -std=c++17 -I.. features_test.cpp -o features_test
//   ./features_test ../../../ml/data/*.csv > c_features.csv
//   cd ../../../ml && python check_firmware_features.py ../firmware/motioncare_c3/test/c_features.csv
// (Arduino IDE зөвхөн sketch-ийн үндсэн хавтас болон src/-ийг хөрвүүлдэг тул энэ test/ хавтас upload-д орохгүй.)
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <string>
#include <vector>
#include "mc_features.h"

int main(int argc, char** argv) {
  const int W = 60, STEP = 5;
  for (int a = 1; a < argc; a++) {
    FILE* fp = fopen(argv[a], "r");
    if (!fp) { perror(argv[a]); return 1; }
    char line[512];
    std::vector<mcf::Axes> rows;
    if (!fgets(line, sizeof line, fp)) { fclose(fp); continue; }  // толгой: t,ax,ay,az,gx,gy,gz,label
    while (fgets(line, sizeof line, fp)) {
      float v[7];
      if (sscanf(line, "%f,%f,%f,%f,%f,%f,%f", &v[0], &v[1], &v[2], &v[3], &v[4], &v[5], &v[6]) != 7) continue;
      // Төхөөрөмж дээр: мэдрэгчийн утгыг round3/round2 хийнэ. CSV аль хэдийн ийм нарийвчлалтай.
      rows.push_back({mcf::round3(v[1]), mcf::round3(v[2]), mcf::round3(v[3]), mcf::round2(v[4]), mcf::round2(v[5]), mcf::round2(v[6])});
    }
    fclose(fp);
    std::string name = argv[a];
    name = name.substr(name.find_last_of('/') + 1);
    float f[mcf::N_FEATURES];
    for (int s = 0; s + W <= (int)rows.size(); s += STEP) {
      mcf::extract(&rows[s], W, f);
      printf("%s,%d", name.c_str(), s);
      for (int i = 0; i < mcf::N_FEATURES; i++) printf(",%.9g", f[i]);
      printf("\n");
    }
  }
  return 0;
}
