#pragma once
#include <cmath>

// tanh saturation with first-order antiderivative anti-aliasing (Parker, Zavalishin and
// Le Bivic, DAFx 2016): the output is the average of tanh over the step from the last input to
// this one, which is the change in log cosh divided by the change in the input.
struct Saturator {
  // log cosh and its slope, tanh, from cubic pieces. Reading them costs a few multiplies where
  // the library functions cost a logarithm and an exponential. The pieces join with matching
  // values and slopes, so the difference of two readings behaves even for tiny steps.
  struct Table {
    static constexpr int kPerUnit = 32, kPieces = 10 * kPerUnit;
    static constexpr double kEnd = double(kPieces) / kPerUnit;
    double c[kPieces][4];

    Table() {
      auto value = [](double x) { return x + std::log1p(std::exp(-2 * x)) - std::log(2.0); };
      const double step = 1.0 / kPerUnit;
      for (int i = 0; i < kPieces; ++i) {
        const double x = i * step, y0 = value(x), y1 = value(x + step);
        const double m0 = std::tanh(x) * step, m1 = std::tanh(x + step) * step;
        c[i][0] = y0;
        c[i][1] = m0;
        c[i][2] = 3 * (y1 - y0) - 2 * m0 - m1;
        c[i][3] = 2 * (y0 - y1) + m0 + m1;
      }
    }

    double logCosh(double x) const {
      const double a = std::fabs(x);
      if (!(a < kEnd)) return a - 0.6931471805599453;   // the straight part, minus log 2
      const double p = a * kPerUnit;
      const int i = int(p);
      const double t = p - i;
      return c[i][0] + t * (c[i][1] + t * (c[i][2] + t * c[i][3]));
    }

    double tanh(double x) const {
      const double a = std::fabs(x);
      if (!(a < kEnd)) return std::copysign(1.0, x);
      const double p = a * kPerUnit;
      const int i = int(p);
      const double t = p - i;
      return std::copysign((c[i][1] + t * (2 * c[i][2] + t * 3 * c[i][3])) * kPerUnit, x);
    }
  };

  double x1 = 0, F1 = 0;   // the last input and log cosh of it

  float tick(const Table& table, float in, float drive) {
    const double x = in * drive, d = x - x1;
    const double now = table.logCosh(x);
    const double y = std::fabs(d) > 1e-5 ? (now - F1) / d : table.tanh(0.5 * (x + x1));
    x1 = x;
    F1 = now;
    return float(y);
  }
};
