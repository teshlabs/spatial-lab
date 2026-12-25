#pragma once
#include <cmath>
#include <vector>

// Integrated loudness at 48 kHz, ITU-R BS.1770: K-weighting, 400 ms
// windows every 100 ms, then an absolute and a relative gate. Not for the audio thread.
class LoudnessMeter {
 public:
  // A live meter keeps no history, so it can run on the audio thread.
  explicit LoudnessMeter(bool live = false) : live_(live) {}

  // Loudness of the last 400 ms.
  double momentary() const { return lufs(last_); }

  void push(const float* left, const float* right, int n) {
    static constexpr double kEven[] = {1, 1};
    const float* const channels[] = {left, right};
    push(channels, kEven, 2, n);
  }

  // As above for up to six channels, each counted by its weight.
  void push(const float* const* channels, const double* weights, int count, int n) {
    for (int i = 0; i < n; ++i) {
      for (int c = 0; c < count; ++c) {
        const double v = weigh(c, channels[c][i]);
        sum_ += weights[c] * v * v;
      }
      if (++count_ == kStep) {
        steps_[step_++ % 4] = sum_ / kStep;
        sum_ = 0;
        count_ = 0;
        if (step_ >= 4) {
          last_ = (steps_[0] + steps_[1] + steps_[2] + steps_[3]) / 4;
          if (!live_) windows_.push_back(last_);
        }
      }
    }
  }

  // Call between pieces of audio that do not follow each other, so no window spans the join.
  void restart() {
    for (auto& channel : state_)
      for (double& v : channel) v = 0;
    sum_ = 0;
    count_ = step_ = 0;
    last_ = 0;
  }

  // LUFS of everything pushed so far. -infinity if nothing is above the absolute gate.
  double integrated() const {
    const double absolute = power(-70);
    const double relative = power(lufs(mean(absolute)) - 10);
    return lufs(mean(relative > absolute ? relative : absolute));
  }

 private:
  static constexpr int kStep = 4800;   // 100 ms

  static double lufs(double p) { return -0.691 + 10 * std::log10(p); }
  static double power(double l) { return std::pow(10.0, (l + 0.691) / 10); }

  double mean(double gate) const {
    double total = 0;
    long n = 0;
    for (double w : windows_)
      if (w > gate) { total += w; ++n; }
    return n ? total / n : 0;
  }

  // The two filters of BS.1770 (table 1 and 2): a high shelf for the head, then a high-pass.
  double weigh(int ch, double x) {
    double* s = state_[ch];
    const double a = x - (-1.69065929318241 * s[0] + 0.73248077421585 * s[1]);
    const double y = 1.53512485958697 * a - 2.69169618940638 * s[0] + 1.19839281085285 * s[1];
    s[1] = s[0];
    s[0] = a;
    const double b = y - (-1.99004745483398 * s[2] + 0.99007225036621 * s[3]);
    const double z = b - 2 * s[2] + s[3];
    s[3] = s[2];
    s[2] = b;
    return z;
  }

  double state_[6][4] = {}, steps_[4] = {}, sum_ = 0;
  int count_ = 0, step_ = 0;
  std::vector<double> windows_;
  double last_ = 0;
  bool live_ = false;
};
