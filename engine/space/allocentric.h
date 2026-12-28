#pragma once
#include <algorithm>
#include <cmath>

// The Cartesian (allocentric) object panner of ITU-R BS.2127: a place in the room as a box, left
// to right, back to front and floor to ceiling, shared between the speakers by balance along each
// axis, with no change of level with distance. Translated from the EBU ADM Renderer (see
// third_party/ear), and held to it by engine/tests/test_allocentric.cpp and tools/check_panner.py.
// Nothing here allocates, so a moving sound can be panned where it is rendered.
namespace allocentric {

constexpr int kMost = 24;   // speakers of the largest layout, without its low channels

struct Position {
  double x = 0, y = 0, z = 0;   // right, front and up, each -1 to 1
};

// A direction (radians, azimuth positive to the left) as a point on the walls, floor or ceiling,
// by BS.2127 section 10's conversion of polar places: what app/src/export/adm.ts's `cartesian`
// does, so that a place means the same in the speakers and in the file.
inline Position fromDirection(double azimuth, double elevation) {
  constexpr double kDegree = 3.14159265358979323846 / 180;
  const double az = azimuth / kDegree, el = elevation / kDegree;
  double z, reach = 1;
  if (std::fabs(el) > 30) {
    z = el > 0 ? 1 : -1;
    reach = std::tan((90 - (45 + 45 * (std::fabs(el) - 30) / 60)) * kDegree);
  } else {
    z = std::tan(1.5 * el * kDegree);
  }
  // The corners of the floor going clockwise from straight ahead.
  static constexpr double kCorner[5][3] = {{0, 0, 1}, {-30, 1, 1}, {-110, 1, -1}, {110, -1, -1}, {30, -1, 1}};
  const auto clockwise = [](double from, double to) {
    const double d = std::fmod(from - to, 360.0);
    return d < 0 ? d + 360 : d;
  };
  int i = 0;
  while (i < 4 && clockwise(kCorner[i][0], az) > clockwise(kCorner[i][0], kCorner[(i + 1) % 5][0])) ++i;
  const double* left = kCorner[i];
  const double* right = kCorner[(i + 1) % 5];
  const double half = clockwise(left[0], right[0]) / 2;
  const double off = half - clockwise(az, right[0]);   // degrees right of the middle of the two
  const double share = 0.5 + 0.5 * std::tan(off * kDegree) / std::tan(half * kDegree);
  const double p = std::atan2(share, 1 - share) / (3.14159265358979323846 / 2);
  const auto clamp = [](double v) { return v < -1 ? -1.0 : v > 1 ? 1.0 : v; };
  return {clamp(reach * (left[1] + (right[1] - left[1]) * p)), clamp(reach * (left[2] + (right[2] - left[2]) * p)), clamp(z)};
}

// A place a distance from the listener, the walls being a metre away: further than that is the wall.
inline Position fromMetres(double front, double left, double up) {
  const double flat = std::hypot(front, left), distance = std::hypot(flat, up);
  if (distance < 1e-9) return {0, 0, 0};
  Position p = fromDirection(std::atan2(left, front), std::atan2(up, flat));
  const double in = distance < 1 ? distance : 1;
  return {p.x * in, p.y * in, p.z * in};
}

namespace detail {

constexpr double kHalfPi = 1.57079632679489661923;

// The speakers either side of `value` among those `use` passes, as coordinates.
template <typename Use>
void bounds(const Position* at, int n, double Position::*axis, double value, Use use, bool& hasLow, double& low, bool& hasHigh,
            double& high) {
  hasLow = hasHigh = false;
  low = high = 0;
  for (int i = 0; i < n; ++i) {
    if (!use(i)) continue;
    const double v = at[i].*axis;
    if (v <= value && (!hasLow || v > low)) low = v, hasLow = true;
    if (v >= value && (!hasHigh || v < high)) high = v, hasHigh = true;
  }
}

// The gain of the speaker at `own` along one axis for a sound at `value`, the speakers either side
// of it being at `low` and `high`.
inline double balance(double own, double value, bool hasLow, double low, bool hasHigh, double high) {
  if (!hasLow) return own != high || !hasHigh ? 0 : 1;
  if (!hasHigh) return own != low ? 0 : 1;
  if (own < low || own > high) return 0;
  if (low == high) return 1;
  const double turn = (value - low) / (high - low) * kHalfPi;
  return own == low ? std::cos(turn) : std::sin(turn);
}

// One speaker's gain along each axis for a sound at (x, y, z).
inline double along(const Position* at, int n, int speaker, int axis, double value) {
  bool hasLow, hasHigh;
  double low, high;
  const Position& own = at[speaker];
  if (axis == 2) {
    bounds(at, n, &Position::z, value, [](int) { return true; }, hasLow, low, hasHigh, high);
    return balance(own.z, value, hasLow, low, hasHigh, high);
  }
  if (axis == 1) {
    bounds(at, n, &Position::y, value, [&](int i) { return at[i].z == own.z; }, hasLow, low, hasHigh, high);
    return balance(own.y, value, hasLow, low, hasHigh, high);
  }
  bounds(at, n, &Position::x, value, [&](int i) { return at[i].z == own.z && at[i].y == own.y; }, hasLow, low, hasHigh, high);
  return balance(own.x, value, hasLow, low, hasHigh, high);
}

// A sound with no size: between the planes, then the rows of each plane, then the two speakers of
// each row.
inline void point(const Position* at, int n, const Position& p, double* out) {
  for (int i = 0; i < n; ++i) {
    bool hasLow, hasHigh;
    double low, high;
    const Position& own = at[i];
    // Below or above every plane, row or column, the nearest takes it all.
    const auto share = [&](double v, double value) {
      if (!hasLow) return v == high ? 1.0 : 0.0;
      if (!hasHigh) return v == low ? 1.0 : 0.0;
      if (v != low && v != high) return 0.0;
      if (low == high) return 1.0;
      const double turn = (value - low) / (high - low) * kHalfPi;
      return v == low ? std::cos(turn) : std::sin(turn);
    };
    bounds(at, n, &Position::z, p.z, [](int) { return true; }, hasLow, low, hasHigh, high);
    double gain = share(own.z, p.z);
    if (gain != 0) {
      bounds(at, n, &Position::y, p.y, [&](int k) { return at[k].z == own.z; }, hasLow, low, hasHigh, high);
      gain *= share(own.y, p.y);
    }
    if (gain != 0) {
      bounds(at, n, &Position::x, p.x, [&](int k) { return at[k].z == own.z && at[k].y == own.y; }, hasLow, low, hasHigh, high);
      gain *= share(own.x, p.x);
    }
    out[i] = gain;
  }
}

inline double normalise(double* v, int n) {
  double power = 0;
  for (int i = 0; i < n; ++i) power += v[i] * v[i];
  const double length = std::sqrt(power);
  for (int i = 0; i < n; ++i) v[i] = length > 1e-16 ? v[i] / length : 0;
  return length;
}

constexpr int kSteps = 40;

inline double scaled(double size) {
  static constexpr double kFrom[] = {0.0, 0.2, 0.5, 0.75, 1.0}, kTo[] = {0.0, 0.3, 1.0, 1.8, 2.8};
  const double v = std::min(size, 1.0);
  if (v <= 0) return 0;
  int i = 1;
  while (i < 4 && v > kFrom[i]) ++i;
  return kTo[i - 1] + (kTo[i] - kTo[i - 1]) * (v - kFrom[i - 1]) / (kFrom[i] - kFrom[i - 1]);
}

// How much of a sound reaches inside the walls, along one axis.
inline double reach(double size, double bound) {
  if (bound >= 2 * size && bound >= 0.4) {
    const double n = std::max(2 * size, 0.4);
    return std::cbrt(n * n * n / (0.16 * 2 * size));
  }
  const double a = bound / 0.4;
  return std::cbrt(bound / 2 * (a * a));
}

// A sound with a size: the gains of point sources over a grid of the room, weighted by how near
// each is to the sound, and the walls' share of it (get_gains in allo_extent.py).
inline void extent(const Position* at, int n, Position p, double width, double height, double depth, double* out) {
  int planes = 0, dim = 0;
  {
    double z[kMost];
    for (int i = 0; i < n; ++i)
      if (std::find(z, z + planes, at[i].z) == z + planes) z[planes++] = at[i].z;
    for (double Position::*axis : {&Position::x, &Position::y, &Position::z})
      for (int i = 1; i < n; ++i)
        if (at[i].*axis != at[0].*axis) {
          ++dim;
          break;
        }
  }
  const int steps[3] = {kSteps, kSteps, planes >= 3 ? kSteps : kSteps / 2};
  const double from[3] = {-1, -1, planes >= 3 ? -1.0 : 0.0};
  if (planes < 3) p.z = std::max(0.0, p.z);
  double s[3] = {std::max(scaled(width), 2.0 / (steps[0] - 1)), std::max(scaled(height), 2.0 / (steps[1] - 1)),
                 std::max(scaled(depth), 2.0 / (steps[2] - 1))};
  bool line = true, flat = true;
  for (int i = 1; i < n; ++i) {
    line = line && at[i].y == at[0].y && at[i].z == at[0].z;
    flat = flat && at[i].z == at[0].z;
  }
  double eff;
  if (line) {
    eff = s[0];
  } else if (flat) {
    eff = 0.75 * std::max(s[0], s[1]) + 0.25 * std::min(s[0], s[1]);
  } else {
    double sorted[3] = {s[0], s[1], s[2]};
    std::sort(sorted, sorted + 3);
    eff = 6.0 / 9 * sorted[2] + 2.0 / 9 * sorted[1] + 1.0 / 9 * sorted[0];
  }
  const double power = eff <= 0.5 ? 6.0 : 6.0 - 4.0 * ((eff - 0.5) / (2.8 - 0.5));

  const double o[3] = {p.x, p.y, p.z};
  double bound = std::min(o[0] + 1, 1 - o[0]);
  if (dim >= 2) bound = std::min({bound, o[1] + 1, 1 - o[1]});
  if (dim >= 3) bound = std::min({bound, o[2] + 1, 1 - o[2]});
  double mu;
  if (dim == 1) {
    const double h = reach(s[0], bound);
    mu = h * h * h;
  } else if (dim == 2) {
    mu = std::pow(reach(s[0], bound) * reach(s[1], bound), 1.5);
  } else {
    mu = reach(s[0], bound) * reach(s[1], bound) * reach(s[2], bound);
  }

  // Per speaker and axis: the sum over the grid, and its two ends, which are the walls.
  double f[3][kMost], first[3][kMost], last[3][kMost];
  for (int axis = 0; axis < 3; ++axis) {
    double values[kSteps], weights[kSteps];
    const int count = steps[axis];
    for (int k = 0; k < count; ++k) {
      values[k] = from[axis] + (1 - from[axis]) * k / (count - 1);
      const double spread = axis == 2 ? s[axis] : 2 * s[axis];
      const double t = 1.5 * (values[k] - o[axis]) / spread;
      weights[k] = std::pow(10.0, -std::min(t * t * t * t, 6.5));
      if (axis == 2) weights[k] *= std::cos(values[k] * (2 * kHalfPi) * (3.0 / 7.0));
    }
    for (int i = 0; i < n; ++i) {
      double sum = 0;
      for (int k = 0; k < count; ++k) {
        const double term = std::pow(along(at, n, i, axis, values[k]) * weights[k], power);
        sum += term;
        if (k == 0) first[axis][i] = term;
        if (k == count - 1) last[axis][i] = term;
      }
      f[axis][i] = sum < std::pow(10.0, -6.5) ? 0 : sum;
    }
  }

  double inside[kMost];
  for (int i = 0; i < n; ++i) inside[i] = f[0][i] * f[1][i] * f[2][i];
  normalise(inside, n);
  for (int i = 0; i < n; ++i) {
    const double fx = f[0][i], fy = f[1][i], fz = f[2][i];
    const double walls = first[0][i] * fy * fz + last[0][i] * fy * fz + fx * first[1][i] * fz + fx * last[1][i] * fz +
                         fx * fy * last[2][i] + fx * fy * first[2][i];
    out[i] = std::pow(walls + mu * inside[i], 1.0 / power);
  }
  normalise(out, n);

  // A very small size fades into the point source.
  constexpr double kFade = 0.2;
  const double alpha = eff < kFade ? std::cos(eff * kHalfPi / kFade) : 0, beta = eff < kFade ? std::sin(eff * kHalfPi / kFade) : 1;
  for (int i = 0; i < n; ++i) {
    const double pointGain = along(at, n, i, 0, o[0]) * along(at, n, i, 1, o[1]) * along(at, n, i, 2, o[2]);
    out[i] = alpha * pointGain + beta * out[i];
  }
  normalise(out, n);
}

// The order a snapped sound chooses between speakers equally near, as BS.2127 has it.
struct Priority {
  double azimuth, elevation;
};

}  // namespace detail

// Snap (channel lock): the place of the speaker nearest the sound, within `reach` of it, or the
// sound's own place. `rank` orders speakers equally near, lowest first.
inline Position snap(const Position* at, int n, const bool* excluded, const int* rank, const Position& p, double reach) {
  constexpr double kTolerance = 1e-5;
  double nearest = 1e30;
  for (int pass = 0; pass < 2; ++pass) {
    int best = -1;
    for (int i = 0; i < n; ++i) {
      if (excluded && excluded[i]) continue;
      const double dx = p.x - at[i].x, dy = p.y - at[i].y, dz = p.z - at[i].z;
      if (std::sqrt(dx * dx + dy * dy + dz * dz) >= reach + kTolerance) continue;
      const double weighted = std::sqrt(dx * dx / 16 + 4 * dy * dy + 32 * dz * dz);
      if (pass == 0) nearest = std::min(nearest, weighted);
      else if (weighted < nearest + kTolerance && (best < 0 || rank[i] < rank[best])) best = i;
    }
    if (pass == 1 && best >= 0) return at[best];
  }
  return p;
}

// The gains of the speakers at `at` for a sound at `p` with this size. Speakers in `excluded`
// (zone control) take nothing; one beside another on a side wall goes out with its whole row, as
// get_excluded in allocentric.py has it.
inline void gains(const Position* at, int n, const bool* excluded, Position p, double width, double height, double depth,
                  double* out) {
  p.x = std::max(-1.0, std::min(1.0, p.x));
  p.y = std::max(-1.0, std::min(1.0, p.y));
  p.z = std::max(-1.0, std::min(1.0, p.z));
  bool out_[kMost] = {};
  bool any = false, all = true;
  for (int i = 0; excluded && i < n; ++i) out_[i] = excluded[i];
  for (int i = 0; excluded && i < n; ++i) {
    if (!out_[i] || std::fabs(at[i].x) != 1.0 || std::fabs(at[i].y) == 1.0) continue;
    for (int k = 0; k < n; ++k)
      if (at[k].y == at[i].y && at[k].z == at[i].z) out_[k] = true;
  }
  for (int i = 0; i < n; ++i) any = any || out_[i], all = all && out_[i];
  if (all) {
    for (bool& shut : out_) shut = false;
    any = false;
  }

  Position kept[kMost];
  int index[kMost], m = 0;
  for (int i = 0; i < n; ++i) {
    out[i] = 0;
    if (!any || !out_[i]) kept[m] = at[i], index[m++] = i;
  }
  double found[kMost];
  if (width == 0 && height == 0 && depth == 0) detail::point(kept, m, p, found);
  else detail::extent(kept, m, p, width, height, depth, found);
  for (int i = 0; i < m; ++i) out[index[i]] = std::isfinite(found[i]) ? found[i] : 0;
}

}  // namespace allocentric
