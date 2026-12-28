#pragma once
#include <istream>
#include <vector>
#include "space/allocentric.h"

// One question as tools/check_panner.py writes it: the speakers, their order for snap, the zone's
// mask, a place, a size and a snap distance (-1 for none). Answers with the gains.
inline bool pannerCase(std::istream& in, std::vector<double>& out) {
  int n = 0;
  if (!(in >> n) || n < 1 || n > allocentric::kMost) return false;
  allocentric::Position at[allocentric::kMost], p;
  int rank[allocentric::kMost];
  bool excluded[allocentric::kMost];
  std::string mask;
  double width, height, depth, reach;
  for (int i = 0; i < n; ++i) in >> at[i].x >> at[i].y >> at[i].z;
  for (int i = 0; i < n; ++i) in >> rank[i];
  in >> mask >> p.x >> p.y >> p.z >> width >> height >> depth >> reach;
  if (!in || int(mask.size()) != n) return false;
  for (int i = 0; i < n; ++i) excluded[i] = mask[size_t(i)] == '1';
  if (reach >= 0) {
    // Speakers a zone shuts out are not snapped to; the rule for rows is applied to them first.
    bool shut[allocentric::kMost];
    for (int i = 0; i < n; ++i) shut[i] = excluded[i];
    p = allocentric::snap(at, n, shut, rank, p, reach);
  }
  out.assign(size_t(n), 0.0);
  allocentric::gains(at, n, excluded, p, width, height, depth, out.data());
  return true;
}
