#pragma once
#include <algorithm>
#include <cmath>


constexpr float kPi = 3.14159265358979f;
inline float dbToGain(float db) { return std::pow(10.f, db / 20.f); }
inline float gainToDb(float g) { return 20.f * std::log10(std::max(g, 1e-9f)); }
