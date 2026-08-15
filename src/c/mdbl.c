#include <pebble.h>

// The JavaScript machine's memory is fixed here, not in the mod manifest — a
// mod is loaded into a machine the C app has already created, so a `creation`
// block in src/embeddedjs/manifest.json has no effect. The stock defaults are
// enough for a bare clock, but not for the roster, the goal log and the picker
// screens: the app dies at startup with "Alloy: Fatal Error / memory full".
#define JS_STACK      (8 * 1024)
#define JS_SLOT_HEAP  (48 * 1024)
#define JS_CHUNK_HEAP (24 * 1024)

int main(void) {
  Window *w = window_create();
  window_stack_push(w, true);

  ModdableCreationRecord cr = {
    .recordSize = sizeof(cr),
    .stack = JS_STACK,
    .slot = JS_SLOT_HEAP,
    .chunk = JS_CHUNK_HEAP,
#ifdef PBL_DEBUG
    // Built with `pebble build --debug`: enable the xsbug JavaScript debugger.
    .flags = kModdableCreationFlagDebug,
#endif
  };
  moddable_createMachine(&cr);

  window_destroy(w);
}
