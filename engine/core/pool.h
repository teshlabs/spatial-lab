#pragma once

// A fixed number of units, made together with the engine, that effects borrow while they are
// in use. Nothing is allocated later: when all are taken, the next effect is refused.
template <class T, int Size>
class Pool {
 public:
  static constexpr int kSize = Size;

  // The number of a free unit, cleared, or -1.
  int take() {
    for (int i = 0; i < Size; ++i)
      if (!used_[i]) {
        used_[i] = true;
        unit_[i].clear();
        return i;
      }
    return -1;
  }
  void give(int i) { used_[i] = false; }
  T& operator[](int i) { return unit_[i]; }

 private:
  T unit_[Size];
  bool used_[Size] = {};
};
