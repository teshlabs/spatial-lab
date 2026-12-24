#pragma once
#include <algorithm>
#include <cmath>

// The passive equaliser of the Pultec EQP-1A, as a wave digital filter. The circuit and its
// resistors are the last version in A. Barrera Herrero, "Pultec EQP-1A modeling with wave
// digital filters" (MSc thesis, Universitat Pompeu Fabra, 2023, CC BY 4.0), the work behind
// Barrera, Lizarraga-Seijas and Font, SMC 2024. The switched capacitors are those of the Gyraf
// Audio schematic it reproduces.
//
// It is series and parallel joins from end to end:
//
//   source - boost-high (top) - [ boost-high (bottom) || C - L - width ]
//          - [ ( cut-high (top) - [ cut-high (bottom) || C - 91 ] )
//              || ( [ cut-low || C ] - 1k - 10k ) ]
//          - [ boost-low || C ] - ground
//
// and the output is taken between the 1k and the 10k. Wave digital filters are Fettweis,
// Proc. IEEE 74(2), 1986.
//
// The network is linear, so what the tree does to its five stores in one sample is a matrix. It
// is read off the tree when the parts change and run in the tree's place, at a quarter of the
// cost and with the same result.
namespace palmwine {

// What is on the circuit's parts at one moment, in ohms, farads and henries.
struct Parts {
  double boostTop, boostBottom, width, peakC, peakL;
  double cutHighTop, cutHighBottom, cutHighC;
  double cutLow, cutLowC, boostLow, boostLowC;
};

constexpr double kSeriesR = 91, kTap = 1000, kFoot = 10000;
// With every knob at nothing the network is a divider by this; the gain after it makes it up.
constexpr double kLoss = 15.5;

class Network {
 public:
  static constexpr int kStores = 5;

  void clear() { for (double& v : state_) v = 0; }

  // Works out the joins for these parts, at `rate` samples a second.
  void set(const Parts& p, double rate) {
    r_[kTop] = p.boostTop;
    r_[kBottom] = p.boostBottom;
    r_[kWidth] = p.width;
    r_[kC1] = 1 / (2 * rate * p.peakC);
    r_[kL1] = 2 * rate * p.peakL;
    r_[kHighTop] = p.cutHighTop;
    r_[kHighBottom] = p.cutHighBottom;
    r_[kCh] = 1 / (2 * rate * p.cutHighC);
    r_[kCutLow] = p.cutLow;
    r_[kCl] = 1 / (2 * rate * p.cutLowC);
    r_[kBoostLow] = p.boostLow;
    r_[kCb] = 1 / (2 * rate * p.boostLowC);

    r_[kTank] = series(sTank_, r_[kC1], r_[kL1]);
    r_[kLeg] = series(sLeg_, r_[kTank], r_[kWidth]);
    r_[kPeak] = parallel(pPeak_, r_[kBottom], r_[kLeg]);
    r_[kShunt] = series(sShunt_, r_[kCh], kSeriesR);
    r_[kLower] = parallel(pLower_, r_[kHighBottom], r_[kShunt]);
    r_[kSideA] = series(sSideA_, r_[kHighTop], r_[kLower]);
    r_[kLows] = parallel(pLows_, r_[kCutLow], r_[kCl]);
    r_[kOut] = series(sOut_, kTap, kFoot);
    r_[kSideB] = series(sSideB_, r_[kLows], r_[kOut]);
    r_[kBoth] = parallel(pBoth_, r_[kSideA], r_[kSideB]);
    r_[kFloor] = parallel(pFloor_, r_[kBoostLow], r_[kCb]);
    r_[kDown] = series(sDown_, r_[kBoth], r_[kFloor]);
    r_[kMiddle] = series(sMiddle_, r_[kPeak], r_[kDown]);
    series(sRoot_, r_[kTop], r_[kMiddle]);

    // Each column of the matrix is what one store alone, or the source alone, leaves behind.
    double at[kStores], next[kStores];
    for (int j = 0; j <= kStores; ++j) {
      for (int i = 0; i < kStores; ++i) at[i] = i == j ? 1 : 0;
      const double out = tree(j == kStores ? 1 : 0, at, next);
      if (j == kStores) {
        d_ = out;
        for (int i = 0; i < kStores; ++i) b_[i] = next[i];
      } else {
        c_[j] = out;
        for (int i = 0; i < kStores; ++i) a_[i][j] = next[i];
      }
    }
  }

  // Takes another's matrix, keeping its own stores.
  void take(const Network& other) {
    std::copy(&other.a_[0][0], &other.a_[0][0] + kStores * kStores, &a_[0][0]);
    std::copy(other.b_, other.b_ + kStores, b_);
    std::copy(other.c_, other.c_ + kStores, c_);
    d_ = other.d_;
  }

  // One sample in volts, one out.
  double tick(double in) {
    double out = d_ * in, next[kStores];
    for (int i = 0; i < kStores; ++i) {
      out += c_[i] * state_[i];
      double v = b_[i] * in;
      for (int j = 0; j < kStores; ++j) v += a_[i][j] * state_[j];
      next[i] = v;
    }
    for (int i = 0; i < kStores; ++i) state_[i] = next[i];
    return out;
  }

 private:
  // One sample through the tree itself, from the waves last sent into the stores to the ones
  // sent now. Resistors send no wave back.
  double tree(double in, const double* was, double* now) const {
    const double c1 = was[0], l1 = was[1], ch = was[2], cl = was[3], cb = was[4];
    // Up the tree: what each join sends towards the source.
    const double tank = -(c1 - l1);   // an inductor sends back what reached it, turned over
    const double leg = -tank;           // width is a resistor
    const double peak = up(pPeak_, 0, leg);
    const double shunt = -ch;
    const double lower = up(pLower_, 0, shunt);
    const double sideA = -lower;
    const double lows = up(pLows_, 0, cl);
    const double sideB = -lows;         // the tap and the foot are resistors
    const double both = up(pBoth_, sideA, sideB);
    const double floor = up(pFloor_, 0, cb);
    const double down_ = -(both + floor);
    const double middle = -(peak + down_);
    // The source holds its voltage whatever comes to it. The sign is put back by the series
    // joins, which each turn it over.
    const double root = middle - 2 * in;

    // Down the tree: what reaches each part.
    double toTop, toMiddle;
    split(sRoot_, root, 0, middle, toTop, toMiddle);
    double toPeak, toDown;
    split(sMiddle_, toMiddle, peak, down_, toPeak, toDown);
    double toBoth, toFloor;
    split(sDown_, toDown, both, floor, toBoth, toFloor);
    double toA, toB;
    split(pBoth_, toBoth, sideA, sideB, toA, toB);
    double unused, toLower;
    split(sSideA_, toA, 0, lower, unused, toLower);
    double toBottom, toShunt;
    split(pLower_, toLower, 0, shunt, toBottom, toShunt);
    double toCh, toSeriesR;
    split(sShunt_, toShunt, ch, 0, toCh, toSeriesR);
    double toLows, toOut;
    split(sSideB_, toB, lows, 0, toLows, toOut);
    double toCutLow, toCl;
    split(pLows_, toLows, 0, cl, toCutLow, toCl);
    double toTap, toFoot;
    split(sOut_, toOut, 0, 0, toTap, toFoot);
    double toBoostLow, toCb;
    split(pFloor_, toFloor, 0, cb, toBoostLow, toCb);
    double toBottomR, toLeg;
    split(pPeak_, toPeak, 0, leg, toBottomR, toLeg);
    double toTank, toWidth;
    split(sLeg_, toLeg, tank, 0, toTank, toWidth);
    double toC1, toL1;
    split(sTank_, toTank, c1, -l1, toC1, toL1);
    now[0] = toC1;
    now[1] = toL1;
    now[2] = toCh;
    now[3] = toCl;
    now[4] = toCb;
    // The voltage on the foot and on the floor: half the sum of the waves to and from each.
    return 0.5 * toFoot + 0.5 * (toCb + cb);
  }

  enum Port {
    kTop, kBottom, kWidth, kC1, kL1, kHighTop, kHighBottom, kCh, kCutLow, kCl, kBoostLow, kCb,
    kTank, kLeg, kPeak, kShunt, kLower, kSideA, kLows, kOut, kSideB, kBoth, kFloor, kDown, kMiddle, kPorts
  };
  // A join of two, seen from above: series if it was made so, and the share of its first.
  struct Join { bool series = true; double share = 0.5; };

  static double series(Join& j, double a, double b) {
    j = {true, a / (a + b)};
    return a + b;
  }
  static double parallel(Join& j, double a, double b) {
    j = {false, b / (a + b)};   // the share of the conductance that is the first's
    return a * b / (a + b);
  }
  static double up(const Join& j, double b1, double b2) { return b2 - j.share * (b2 - b1); }
  static void split(const Join& j, double x, double b1, double b2, double& a1, double& a2) {
    if (j.series) {
      a1 = b1 - j.share * (x + b1 + b2);
      a2 = -(x + a1);
    } else {
      a2 = x + up(j, b1, b2) - b2;
      a1 = a2 + b2 - b1;
    }
  }

  double r_[kPorts] = {};
  Join sTank_, sLeg_, pPeak_, sShunt_, pLower_, sSideA_, pLows_, sOut_, sSideB_, pBoth_, pFloor_, sDown_, sMiddle_, sRoot_;
  double state_[kStores] = {};   // the last wave into each store
  double a_[kStores][kStores] = {}, b_[kStores] = {}, c_[kStores] = {}, d_ = 0;
};

}  // namespace palmwine
