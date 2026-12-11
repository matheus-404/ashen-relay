# Ashen Relay

Ashen Relay is a browser-based first-person arena shooter. Fight through enemy waves on a rebuilt Lockout-inspired map, switch weapons, manage ammunition, and survive each round.

## Screenshots

![Arena overview](screenshots/gameplay-overview.png)

![Combat gameplay](screenshots/combat-gameplay.png)

## Play

Open `index.html` in a desktop browser with WebGPU support. For the most reliable experience, serve the project from a local web server and open its address in the browser. The game asks for pointer lock when a match starts; press **Esc** to pause or release the mouse.

## Controls

| Action | Keyboard / mouse |
|---|---|
| Move | W, A, S, D or arrow keys |
| Look | Mouse |
| Fire | Left mouse button |
| Aim | Right mouse button |
| Jump | Space |
| Crouch | C or left Ctrl |
| Melee | V or middle mouse button |
| Reload | R |
| Interact | E |
| Throw grenade | G or mouse button 4 |
| Switch grenade | X |
| Switch weapons | 1, 2, Q, or mouse wheel |
| Pause | Esc or P |
| Toggle HUD | H |
| Fullscreen | F11 |

Controls can be rebound in the in-game settings. Gamepad and touch controls are also supported.

## Build

The checked-in `index.html` is the playable build. To regenerate it on Windows, run:

```powershell
powershell -ExecutionPolicy Bypass -File tools/build.ps1
```

The build script bundles the files in `src/` into `index.html`.
