// -----------------------------------------------------------------------------
// Scene action handlers (manifest `scene_actions`, Gladys 5.1+). Read-only:
// `read_gateway` reads the gateway at once and hands its values to the next
// steps of the scene (devices connected, devices known). A gateway that
// cannot be read throws an ActionFailure (red in Gladys), so that the scene
// does not go on with stale values.
// -----------------------------------------------------------------------------

export const SCENE_ACTIONS = {
  async read_gateway(hub) {
    return hub.sceneOutputs();
  },
};
