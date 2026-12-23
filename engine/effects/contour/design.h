#pragma once
#include <algorithm>
#include <cmath>

// Fits a second order (or first order) digital section to an analogue one, so that the curve
// keeps its shape up to 20 kHz instead of being squeezed towards 24 kHz.
//
// The squared response of a biquad is a ratio of two quadratics in phi = sin^2(w/2) (M. Vicanek,
// "Matched Second Order Digital Filters", 2016). His closed forms match a few points; here the
// whole curve up to 20 kHz is matched by least squares. Poles and zeros are written as
// reflection coefficients tanh(u), so every u is a stable, minimum phase filter, and the sums
// that nearly cancel at low frequencies are exact.
namespace contour {

constexpr double kSampleRate = 48000;

enum class Shape { Bell, LowShelf, HighShelf, Tilt, LowCut, HighCut, LowCut1, HighCut1 };

// H(s) = (n0 + n1 s + n2 s^2) / (d0 + d1 s + d2 s^2), with s in units of the band's frequency.
struct Analog {
  double n[3], d[3];
  int order;
  bool zeroAtDc;

  static Analog of(Shape shape, double db, double q) {
    const double a = std::pow(10.0, db / 40), r = std::sqrt(a);
    switch (shape) {
      case Shape::Bell:      return {{1, a / q, 1}, {1, 1 / (a * q), 1}, 2, false};
      // The shelves of R. Bristow-Johnson's "Audio EQ Cookbook".
      case Shape::LowShelf:  return {{a * a, a * r / q, a}, {1, r / q, a}, 2, false};
      case Shape::HighShelf: return {{a, a * r / q, a * a}, {a, r / q, 1}, 2, false};
      // One pole, half the gain down at the bottom and half up at the top.
      case Shape::Tilt:      return {{1, a, 0}, {a, 1, 0}, 1, false};
      case Shape::LowCut:    return {{0, 0, 1}, {1, 1 / q, 1}, 2, true};
      case Shape::HighCut:   return {{1, 0, 0}, {1, 1 / q, 1}, 2, false};
      case Shape::LowCut1:   return {{0, 1, 0}, {1, 1, 0}, 1, true};
      default:               return {{1, 0, 0}, {1, 1, 0}, 1, false};
    }
  }

  // Squared magnitude at x times the band's frequency.
  double power(double x) const {
    const double a = n[0] - n[2] * x * x, b = n[1] * x, c = d[0] - d[2] * x * x, e = d[1] * x;
    return (a * a + b * b) / (c * c + e * e);
  }
};

// A digital section, a0 = 1.
struct Biquad {
  double b0 = 1, b1 = 0, b2 = 0, a1 = 0, a2 = 0;
};

// What a design leaves behind, to start the next one from when little has changed.
struct Fit {
  double u[4] = {};
  bool valid = false;
};

class Design {
 public:
  Design(Shape shape, double hz, double db, double q)
      : proto_(Analog::of(shape, db, q)), hz_(hz), params_(proto_.zeroAtDc ? proto_.order + 1 : 2 * proto_.order),
        dc_(proto_.zeroAtDc ? 0 : proto_.power(0)) {
    points(hz, q);
  }

  // Fits, starting from `fit` if it holds a solution and from the analogue poles and zeros
  // carried over by z = exp(sT) if it does not. Returns the worst error at the fitted points,
  // where 1 means 0.1 dB up to 16 kHz or 0.5 dB above.
  double solve(Fit& fit, int iterations = 30) {
    double u[4] = {};
    if (fit.valid) std::copy(fit.u, fit.u + 4, u);
    else initial(u);
    double error = descend(u, iterations);
    if (fit.valid && error > 1) {
      // The old solution led somewhere poor; start again.
      double fresh[4] = {};
      initial(fresh);
      const double other = descend(fresh, iterations);
      if (other < error) {
        error = other;
        std::copy(fresh, fresh + 4, u);
      }
    }
    std::copy(u, u + 4, fit.u);
    fit.valid = true;
    return error;
  }

  Biquad biquad(const Fit& fit) const {
    const double* u = fit.u;
    const int n = proto_.order;
    double s1, d1, s2 = 1, d2 = 1;
    refl(u[0], s1, d1);
    if (n == 2) refl(u[1], s2, d2);
    Biquad out;
    out.a1 = (s1 - 1) * (n == 2 ? s2 : 1);
    out.a2 = n == 2 ? s2 - 1 : 0;
    if (proto_.zeroAtDc) {
      const double g = std::sqrt(std::exp(u[n])) / (n == 2 ? 4 : 2);
      out.b0 = g;
      out.b1 = n == 2 ? -2 * g : -g;
      out.b2 = n == 2 ? g : 0;
    } else {
      double s3, d3, s4 = 1, d4 = 1;
      refl(u[n], s3, d3);
      if (n == 2) refl(u[n + 1], s4, d4);
      const double a0 = n == 2 ? s1 * s2 : s1;
      const double g = std::sqrt(dc_) * a0 / (s3 * s4);
      out.b0 = g;
      out.b1 = g * (s3 - 1) * s4;
      out.b2 = n == 2 ? g * (s4 - 1) : 0;
    }
    return out;
  }

 private:
  static constexpr int kPoints = 29;

  // 1 + tanh u and 1 - tanh u, each worked out without subtracting nearly equal numbers.
  static void refl(double u, double& sum, double& difference) {
    u = std::min(18.0, std::max(-18.0, u));
    sum = 2 / (1 + std::exp(-2 * u));
    difference = 2 / (1 + std::exp(2 * u));
  }

  void points(double hz, double q) {
    const double near[] = {1.0, 1 - 0.5 / q, 1 + 0.5 / q, 1 - 1.2 / q, 1 + 1.2 / q, 0.5, 0.7, 0.85,
                           1.2, 1.4, 2.0, 0.2, 4.0};
    const double fixed[] = {10, 100, 500, 1500, 3000, 5000, 7000, 9000,
                            11000, 13000, 14500, 16000, 17000, 18000, 19000, 20000};
    count_ = 0;
    auto add = [&](double f) {
      if (f <= 5 || f > 20000) return;
      const double half = std::sin(3.14159265358979323846 * f / kSampleRate);
      phi_[count_] = half * half;
      target_[count_] = proto_.power(f / hz);
      // Deep in a cut's stop band the difference cannot be heard.
      weight_[count_] = target_[count_] < 1.6e-5 ? 0 : f <= 16000 ? 10 : 2.25;
      ++count_;
    };
    for (double m : near) add(hz * m);
    for (double f : fixed) add(f);
  }

  // The image of the roots of c0 + c1 s + c2 s^2 under z = exp(sT), as values of u.
  void matched(const double c[3], int order, double* u) const {
    const double w0 = 2 * 3.14159265358979323846 * hz_ / kSampleRate;
    if (order == 1) {
      const double sigma = std::min(w0 * c[0] / c[1], 30.0);
      u[0] = 0.5 * std::log(-std::expm1(-sigma) / (1 + std::exp(-sigma)));
      return;
    }
    const double b = c[1] / c[2], k = c[0] / c[2], disc = b * b / 4 - k;
    double atDc, atNyquist, a2, oneMinus;
    if (disc < 0) {
      const double sigma = std::min(w0 * b / 2, 30.0), theta = std::min(w0 * std::sqrt(-disc), 3.14159265358979323846);
      const double r = std::exp(-sigma), half = std::sin(theta / 2) * std::sin(theta / 2);
      atDc = (1 - r) * (1 - r) + 4 * r * half;
      atNyquist = (1 + r) * (1 + r) - 4 * r * half;
      a2 = r * r;
      oneMinus = -std::expm1(-2 * sigma);
    } else {
      const double one = std::min(w0 * (b / 2 - std::sqrt(disc)), 30.0);
      const double two = std::min(w0 * (b / 2 + std::sqrt(disc)), 30.0);
      atDc = std::expm1(-one) * std::expm1(-two);
      atNyquist = (1 + std::exp(-one)) * (1 + std::exp(-two));
      a2 = std::exp(-one - two);
      oneMinus = -std::expm1(-one - two);
    }
    u[0] = 0.5 * std::log(atDc / atNyquist);
    u[1] = 0.5 * std::log((1 + a2) / oneMinus);
  }

  void initial(double* u) const {
    const int n = proto_.order;
    matched(proto_.d, n, u);
    if (proto_.zeroAtDc) {
      // The level of the pass band, taken from the highest point.
      u[n] = 0;
      double a[4], b[4];
      terms(u, phi_[count_ - 1], a, b);
      u[n] = std::log(std::max(a[0] * target_[count_ - 1] / std::max(b[0], 1e-30), 1e-30));
    } else if (proto_.n[1] == 0 && proto_.n[2] == 0) {
      u[n] = 0;
      if (n == 2) u[n + 1] = 0;
    } else {
      matched(proto_.n, n, u + n);
    }
  }

  // Squared magnitudes of denominator and numerator at phi: a[0] and b[0], then for each
  // parameter the derivative of their logarithm.
  void terms(const double* u, double p, double a[5], double b[5]) const {
    const int n = proto_.order;
    const double q = 1 - p, m = 16 * p * q;
    double s1, d1, s2 = 1, d2 = 1;
    refl(u[0], s1, d1);
    if (n == 2) refl(u[1], s2, d2);
    const double a0 = n == 2 ? (s1 * s2) * (s1 * s2) : s1 * s1;
    const double a1 = n == 2 ? (d1 * s2) * (d1 * s2) : d1 * d1;
    const double a2 = n == 2 ? 1 - s2 : 0;
    const double den = a0 * q + a1 * p + a2 * m;
    a[0] = den;
    a[1] = (2 * d1 * a0 * q - 2 * s1 * a1 * p) / den;
    if (n == 2) a[2] = (2 * d2 * a0 * q + 2 * d2 * a1 * p - s2 * d2 * m) / den;
    if (proto_.zeroAtDc) {
      const double top = std::exp(u[n]);
      b[0] = n == 2 ? top * p * p : top * p;
      // Its own level is the only thing the numerator has.
      b[n + 1] = 1;
      return;
    }
    double s3, d3, s4 = 1, d4 = 1;
    refl(u[n], s3, d3);
    if (n == 2) refl(u[n + 1], s4, d4);
    const double b0 = dc_ * a0;
    const double b1 = b0 * (d3 / s3) * (d3 / s3);
    const double b2 = n == 2 ? b0 * (1 - s4) / (s3 * s4 * s3 * s4) : 0;
    const double num = b0 * q + b1 * p + b2 * m;
    b[0] = num;
    // The denominator's parameters move the level at DC, and with it the whole numerator.
    b[1] = 2 * d1;
    if (n == 2) b[2] = 2 * d2;
    b[n + 1] = (-4 * b1 * p - 2 * d3 * b2 * m) / num;
    if (n == 2) b[n + 2] = -b0 * (d4 * d4) / (s3 * s3 * s4 * s4) * m / num;
  }

  // Residuals and their derivatives. Returns the worst residual.
  double residuals(const double* u, double r[kPoints], double (*jacobian)[4]) const {
    double worst = 0;
    const int n = proto_.order;
    for (int i = 0; i < count_; ++i) {
      r[i] = 0;
      if (jacobian) std::fill(jacobian[i], jacobian[i] + 4, 0.0);
      if (weight_[i] == 0) continue;
      double a[5] = {}, b[5] = {};
      terms(u, phi_[i], a, b);
      constexpr double kDb = 4.342944819032518;   // 10 / ln 10
      r[i] = kDb * weight_[i] * std::log(std::max(b[0], 1e-30) / std::max(a[0] * target_[i], 1e-30));
      worst = std::max(worst, std::abs(r[i]));
      if (!jacobian) continue;
      for (int j = 0; j < params_; ++j) {
        const double fromB = proto_.zeroAtDc ? (j == n ? b[n + 1] : 0) : b[j + 1];
        const double fromA = j < n ? a[j + 1] : 0;
        jacobian[i][j] = kDb * weight_[i] * (fromB - fromA);
      }
    }
    return worst;
  }

  // Levenberg-Marquardt, leaning on the worst points more each step so that the result is
  // close to the smallest worst error.
  double descend(double* u, int iterations) const {
    double r[kPoints], trial[kPoints], jacobian[kPoints][4], lean[kPoints];
    std::fill(lean, lean + kPoints, 1.0);
    double current[4];
    std::copy(u, u + 4, current);
    double worst = residuals(current, r, jacobian);
    double best = worst, mu = 1e-3;
    for (int it = 0; it < iterations && best > 0.3; ++it) {
      double h[4][4] = {}, g[4] = {};
      for (int i = 0; i < count_; ++i)
        for (int j = 0; j < params_; ++j) {
          g[j] -= lean[i] * jacobian[i][j] * r[i];
          for (int k = 0; k < params_; ++k) h[j][k] += lean[i] * jacobian[i][j] * jacobian[i][k];
        }
      for (int j = 0; j < params_; ++j) h[j][j] += mu * (h[j][j] + 1e-9);
      double step[4] = {};
      solveLinear(h, g, step);
      double next[4];
      for (int j = 0; j < 4; ++j) next[j] = current[j] + step[j];
      residuals(next, trial, nullptr);
      double before = 0, after = 0;
      for (int i = 0; i < count_; ++i) {
        before += lean[i] * r[i] * r[i];
        after += lean[i] * trial[i] * trial[i];
      }
      if (!(after < before)) {
        mu *= 8;
        continue;
      }
      std::copy(next, next + 4, current);
      worst = residuals(current, r, jacobian);
      mu *= 0.3;
      double mean = 0;
      for (int i = 0; i < count_; ++i) {
        lean[i] *= std::sqrt(std::abs(r[i]) + 0.5);
        mean += lean[i] / count_;
      }
      for (int i = 0; i < count_; ++i) lean[i] /= mean;
      if (worst < best) {
        best = worst;
        std::copy(current, current + 4, u);
      }
    }
    return best;
  }

  // Gaussian elimination; h is symmetric and positive, so no pivoting is needed.
  void solveLinear(double h[4][4], double g[4], double x[4]) const {
    for (int k = 0; k < params_; ++k)
      for (int i = k + 1; i < params_; ++i) {
        const double f = h[i][k] / h[k][k];
        for (int j = k; j < params_; ++j) h[i][j] -= f * h[k][j];
        g[i] -= f * g[k];
      }
    for (int k = params_ - 1; k >= 0; --k) {
      double sum = g[k];
      for (int j = k + 1; j < params_; ++j) sum -= h[k][j] * x[j];
      x[k] = sum / h[k][k];
      if (!std::isfinite(x[k])) x[k] = 0;
    }
  }

  Analog proto_;
  double hz_;
  int params_;
  double dc_;
  int count_ = 0;
  double phi_[kPoints], target_[kPoints], weight_[kPoints];
};

}  // namespace contour
