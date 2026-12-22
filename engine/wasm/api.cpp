// C interface to the engine. The browser uses it now and the Android build can use it later.
#include "../space/encode.h"

extern "C" {

// Lets the page confirm that the module it loaded can actually compute.
float sl_front_gain() {
  float g[16];
  encode3(0, 0, g);
  return g[0] + g[3];
}

}
