// A native STR clip projected onto the HUD so it follows the player even
// when combat is slowed or the camera zooms during the final hit.
export function createMvpBadge(game, effects) {
  // A mounted character can lean much lower during the killing blow.
  const height = Math.max(84, Math.min(120, game.playerIdleHeight));
  let clip;
  return {
    restart() {
      clip?.view.destroy({ children: true });
      clip = effects.clip("mvp", 0, 0, 1);
      clip.view.label = "MVP";
      clip.view.zIndex = 1;
      game.numberLayer.addChild(clip.view);
    },
    update(dt, settings) {
      const { player } = game;
      const { view } = clip;
      if (player.dead || clip.update(dt * 1000)) {
        view.destroy({ children: true });
        return true;
      }
      const { x, y } = player.view;
      const pos = game.screenPos(x, y);
      const zoom = game.pixelScale(x, y);
      const head = pos.y - height * zoom;
      // The STR rises from 83 to 160 pixels above its origin. Keep that
      // motion intact and reserve room above the rider on short screens.
      const size = Math.min(zoom, 1.3, game.app.screen.width / 270, Math.max(.55, head / 180));
      view.visible = zoom > 0 && player.view.visible;
      view.scale.set(size);
      view.position.set(Math.round(pos.x), Math.round(head + 82 * size));
      view.alpha = settings.fxOpacity;
      return false;
    },
  };
}
