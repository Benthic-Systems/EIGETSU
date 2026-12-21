# Fate/Samurai Remnant Keyboard & Controller Experience Audit 001

| Field | Value |
|---|---|
| Report ID | research-input-and-controller-experience-audit-001 |
| Date | 2026-12-16 |
| Game | Fate/Samurai Remnant (PC, Steam AppID 1902690) |
| Game edition/build | PC (Steam); Windows 10/11 64-bit; DirectX 11; Katana Engine |
| Status | Draft for review |
| Scope | Keyboard/mouse usability and controller switching/input behavior, using public documentation and community reports only |
| Constraint | Read-only research. No executable, memory, DLL, hook, or asset inspection; no installation or configuration changes on any computer; no contact with the publisher; no legal conclusions |

Evidence labels follow [research/README.md](README.md): **Verified**, **Strongly supported**, **Hypothesis**, **Unknown**, **Disproven**.

## Executive summary

- **Verified** The game can be played with the keyboard alone. A Steam community thread answers "Can I play it on the keyboard" with "Yes, you can. It feels better on a game pad but if that's not an option you can use a keyboard just fine" (community report).
- **Verified** The game has extensive built-in input customization: keyboard rebinding (with some keys unchangeable), mouse sensitivity options, camera rotation speed, vertical/horizontal camera inversion, a reset-Y-axis option, lock-on target switching via the scroll wheel, and a Performance/Graphics game mode (in-game settings dump; PCGamingWiki).
- **Verified** Controller support is documented for XInput-compatible controllers (Xbox button prompts, Impulse Trigger support), DirectInput-compatible controllers (Directinput button prompts), PlayStation controllers (button prompts, motion sensors, light bar, adaptive trigger, DualSense haptic feedback), and Nintendo controllers (Nintendo button prompts, face button layout, motion sensors) per PCGamingWiki.
- **Verified** Steam Input can be used for this game even though the game likely does not implement the Steam Input API: Steam Input supports any game on Steam via legacy mode (remapping any physical input to any other) and via gamepad emulation, mouse and keyboard emulation, or the Steam Input API (Steamworks documentation).
- **Verified** 19 community configurations exist for this game in the Steam Input Configurator database (SteamInputDB).
- **Hypothesis** No documentation or community evidence shows automatic switching between keyboard/mouse and controller, or automatic input-prompt switching. A conflicting community report says the game stutters when a keyboard and a controller are connected at the same time (single report).

## Research question

What input options the game already provides for keyboard/mouse and controller use, what controller types are supported, whether Steam Input can improve usability, and what configuration is recommended. This report distinguishes confirmed features from undocumented behavior.

## Scope and exclusions

Included:

- Public store, wiki, official update, and community sources.
- Steamworks documentation for Steam Input behavior.
- Microsoft documentation for XInput/DirectInput.

Excluded:

- Any game installation, executable inspection, memory inspection, DLL injection, hook installation, or runtime testing.
- Any modification of game files or settings on a real machine.
- Contact with the publisher.
- Legal analysis.

## Method and sources

- Web sources were read: Steam store page, PCGamingWiki game page, SteamDB, ProtonDB, official KOEI TECMO America update page, PlayStation Store page, Steam community discussions, StrategyWiki, Spottis, Magic Game World, a community-captured in-game settings dump (a public gist), the Japanese strategy wiki, SteamInputDB, the Nexus Mods forums, Steamworks documentation, and Microsoft Learn documentation.
- No game files were inspected and no tool was executed against the game.

## Game edition, build, and relevant configuration

- **Verified** The game is available on PC (Steam, AppID 1902690), with Windows 10/11 64-bit requirements and DirectX 11 listed in the Steam system requirements (Steam store).
- **Verified** PCGamingWiki lists the engine as Katana Engine (PCGamingWiki).
- **Unknown** The exact input API used by the game (XInput, DirectInput, or something else) is not documented in the public sources reviewed.
- Relevant in-game configuration menus identified from the community settings dump: Control Settings (Confirm/Cancel targets), Keyboard Settings (three rebinding sub-menus), Mouse Settings (mouse sensitivity, camera rotation speed, lock-on switching), Camera Settings (vertical/horizontal camera, reset-Y-axis, speed, auto lock-on), General Settings (game mode: Performance or Graphics), and Graphics Settings (resolution, screen mode, V-Sync, quality presets, anti-aliasing toggle).
- **Verified** Hardware/OS: Windows 10 64-bit / Windows 11 (Steam system requirements). No specific hardware was used in this research; no game installation was available in the audit environment.
- **Tools**: web search and web fetch only; no local tool was executed against the game.

## Findings

### 1. Existing game support

#### 1.1 Keyboard and mouse

Default keyboard bindings (Strongly supported; two independent community references agree):

| Action | Default keyboard binding |
|---|---|
| Move (forward/back/left/right) | W / S / A / D |
| Camera (up/down/left/right) | Y / B / G / H |
| Lock On / Guide | LAlt |
| Normal Attack / Talk / Interact | J |
| Heavy Attack | I |
| Valor Strike / Noble Phantasm | L |
| Jump | Space |
| Spell / Change Stance | LCtrl |
| Affinity Technique / Switch Servant | F |
| Reset Camera | Q |
| Evade / Sprint | E |
| Pause | Tab (see note below) |

Note: StrategyWiki lists Tab as Pause; Magic Game World instead lists Tab for Display Info Screen. The default for Tab is therefore **Unknown**.

- **Verified** Enter and Back Space cannot be rebound (PCGamingWiki input notes; Magic Game World default key bindings). The Confirm/Cancel actions themselves can be assigned to other inputs (for example controller buttons) in the General Settings (community settings dump).
- **Verified** Display Info Screen and Display Map exist as assignable keyboard actions (community settings dump), but their default key assignments are **Unknown**.
- **Verified** Keyboard rebinding exists: the in-game Keyboard Settings offer "Reassign actions for gamepad buttons and keyboard keys", "Reassign actions for gamepad buttons", and "Reassign actions for keyboard keys" (community settings dump). Some actions are unchangeable ("Unmodifiable ... Key binds for this action cannot be changed") and some keys may be duplicated across action categories (community settings dump).
- **Verified** Mouse settings exist: "Adjust mouse sensitivity during battle" and "Adjust mouse sensitivity during exploration" (community settings dump). PCGamingWiki notes these are referred to as "Mouse Sensitivity 1/2".
- **Verified** Camera rotation speed can be adjusted for battle and exploration, but "This will not be applied to mouse operations" (community settings dump).
- **Verified** Vertical/Horizontal Camera options exist (Standard/Inverted) (community settings dump); PCGamingWiki notes mouse Y-axis inversion is referred to as "Vertical/Horizontal Camera".
- **Verified** A reset-Y-axis option exists for Reset Camera (community settings dump).
- **Verified** Lock-on target switching via the scroll wheel has Standard (scroll up cycles to the enemy on the right) and Inverted options (community settings dump).
- **Verified** Game mode selection exists: Performance (max 120 FPS) or Graphics (max 60 FPS) (community settings dump).
- **Verified** Official update notes for version 1.0.4 (Steam version): "Confirm and cancel actions can now be performed using a mouse" and "Button guides will now display the corresponding mouse buttons when mouse buttons were assigned in the Keyboard Settings".
- **Unknown** Mouse acceleration and mouse input in menus are not documented in the public sources reviewed (PCGamingWiki input table leaves these blank).
- **Hypothesis** A community wishlist in a Steam discussion suggests rebinding the attack buttons to 1/2/3 (to distinguish them during duels), setting mouse sensitivity to maximum in battle, and unfixing the camera (community report).

#### 1.2 Controller support and customization

- **Verified** PCGamingWiki's input section records the following controller-type support: XInput-compatible controllers (Xbox button prompts; Impulse Trigger support), DirectInput-compatible controllers (Directinput button prompts), PlayStation controllers (PlayStation button prompts; motion sensors support; light bar support; adaptive trigger support; DualSense haptic feedback support; connection modes), Nintendo controllers (Nintendo button prompts; face button layout support; motion sensors support; connection modes), and other controllers (peripheral devices support; additional button prompts).
- **Verified** Third-party app-info aggregators list Steam feature flags for this game including "Full controller support", "Keyboard Only Option", and "Partial Controller Support" (Steambase, SRec). SteamDB records `controller_support` as `partial`.
- **Verified** In-game gamepad rebinding settings and controller sensitivity exist per PCGamingWiki: controller sensitivity is referred to as "Speed (Battle/Field)"; controller Y-axis inversion is listed.
- **Verified** PlayStation Store accessibility data for the PS4/PS5 versions: "Controller Remapping (Basic)", "Playable without Motion Controls", "Playable without Touch Controls", "Playable without Controller Vibration", and "Playable without Adaptive Trigger Effect"; "Vibration function supported (DualSense wireless controller)".
- **Verified** Default PlayStation/Xbox-style controller mappings (community control-mapping references; Spottis; also ResetEra-style layout data): Battle — Normal Attack = Square (X), Heavy Attack = Triangle (Y), Valor Strike / Noble Phantasm = Circle (B), Jump = X (A), Evade = R2 (RT), Spell / Change Stance = L1 (LB), Affinity Technique / Switch Servant = R1 (RB), Substitution (hold R1) = L1 (LB), Reset Camera = L2 (LT), Lock On = R3 (R3). Exploration — Talk/Interact = Square (X), Jump = X (A), Sprint = R2 (RT), Guide = R3 (R3).
- **Verified** A ResetEra report states that with a wired PS5 controller, the Steam version has haptic feedback support.
- **Verified** A Steam community report notes that the Switch Pro controller's town map button did not work in the game (the user had to use the keyboard to open the map).
- **Unknown** Whether the game exposes separate in-game controller rebinding options on PC beyond what PCGamingWiki lists.

#### 1.3 Hotplugging, switching, simultaneous input, and button prompts

- **Unknown** Controller hotplugging is not documented in the public sources reviewed (PCGamingWiki input table leaves it blank).
- **Unknown** Simultaneous controller + keyboard/mouse input is not documented (PCGamingWiki input table leaves it blank).
- **Hypothesis** A single Steam community report describes constant stuttering that the reporter associates with having a keyboard and a controller connected at the same time; unplugging the keyboard removed the stutter for that reporter. Another participant suggested a Windows issue or keyboard hardware/software as the cause; a third participant reported no issue with a Logitech keyboard/mouse plus a PS5 controller (without extra software). Conflicting, unreproduced.
- **Unknown** Automatic switching between keyboard/mouse and controller, and automatic input-prompt switching, are not documented (PCGamingWiki "Input prompt override" row is blank).
- Partial evidence about prompts: SteamDB's Steam Deck automated test records a passing "Controller glyphs match device" result (SteamDB app page); a Nexus Mods item is titled "Fate/Samurai Remnant/PlayStation Glyphs for the button inputs on Xbox controller", suggesting device-specific prompt glyphs are observed; the Switch Pro town map report suggests prompt/button mismatches for that controller.

### 2. Steam Input

Steamworks documentation (Verified where quoted):

- **Verified** "Steam Input" is the umbrella term for the software, hardware, and configuration utilities Steam uses to interface with games (Steamworks, Steam Input General Concepts).
- **Verified** The Steam Input Configurator (SIC) sits between the player and the game and can be used in legacy mode or native mode (Steam Input General Concepts).
- **Verified** Legacy mode is a compatibility mode for games that have not implemented the Steam Input API: the player can remap any physical input to any other physical input (for example, making the "A" button simulate the keyboard "Enter", or a full pull of the left analog trigger simulate a mouse click). It works with any supported input device, not just the Steam Controller (Legacy Mode Bindings; Steam Input General Concepts).
- **Verified** Known limitation of legacy mode: games programmed to assume that gamepad and mouse controls will never both be active simultaneously have been known to suffer from glitches when a configuration violates those assumptions; also, the game has no idea the configurator is spoofing input, so on-screen glyphs for controller inputs will probably not match up (Steam Input General Concepts).
- **Verified** Steam Input translates the user's input into what the game understands through either Gamepad Emulation, Mouse and Keyboard Emulation, or the Steam Input API (Steam Input Gamepad Emulation - Best Practices).
- **Verified** On Windows, gamepad emulation hooks traditional gamepad input APIs such as XInput, DirectInput, RawInput, and Windows.Gaming.Input and injects an emulated Xbox controller device (Steam Input Gamepad Emulation - Best Practices).
- **Verified** Legacy mode bindings can remap controller inputs to mouse buttons, mousewheel up/down, keyboard keys, and XInput gamepad inputs (Legacy Mode Bindings).
- **Verified** Built-in Steam Input templates include "Gamepad", "Gamepad With High Precision Camera/Aim", "Gamepad with Camera Controls", and mouse/keyboard configurations (Steam Input Gamepad Emulation - Best Practices).
- **Verified** Valve's guidance for games not using the Steam Input API lists "Five Golden Rules": on-screen icons should match the input device; the mouse cursor should match the input device; all devices should work 100%; Dpad, analog stick, and mouse can all be used to navigate menus; a disconnected gamepad should pause the game (Getting Started for Developers).
- **Verified** Valve notes that "Most games allow mouse input, or gamepad input, but not both at the same time" (Getting Started for Developers).
- **Verified** 19 community configurations exist for Fate/Samurai Remnant in SteamInputDB (Examples: "Keyboard (WASD) and Mouse", "Fate/Samurai Remnant PS5 Layout", "PS5 Dualsense Layout", "Fate with trackpadd", "Walk / Run Fix", "F/SR with Easy Shortcuts", Switch Pro and Xbox 360 layouts) (SteamInputDB game page).

### 3. Controller compatibility

- **Verified** Xbox controllers are XInput-compatible for this game: PCGamingWiki records "Xbox button prompts" and "Impulse Trigger support" for XInput-compatible controllers (PCGamingWiki).
- **Verified** PlayStation controllers: PCGamingWiki records "PlayStation button prompts", motion sensors support, light bar support, adaptive trigger support, and DualSense haptic feedback support; PlayStation Store data confirms DualSense vibration and basic controller remapping, and playability without motion/vibration/adaptive trigger (PCGamingWiki; PlayStation Store).
- **Verified** Nintendo controllers: PCGamingWiki records "Nintendo button prompts", face button layout support, and motion sensors support (PCGamingWiki). A community report says the Switch Pro controller's town map button did not work (Steam discussion).
- **Verified** DirectInput-compatible controllers get "Directinput button prompts" (PCGamingWiki).
- **Verified** General XInput/DirectInput facts (Microsoft Learn, "Comparison of XInput and DirectInput features"): XInput enables an application to receive input from XUSB controllers, supports up to four controllers, reports the two analog triggers separately, and provides vibration; DirectInput is a legacy API that combines the left and right triggers into one axis and does not provide XInput vibration; XUSB devices are also enumerated by DirectInput but should not be handled through DirectInput.
- **Unknown** Whether the game itself uses XInput, DirectInput, or another API is not documented in the public sources reviewed.

## Confirmed capability summary

| Capability | State | Evidence |
|---|---|---|
| Keyboard-only play | Supported | Steam community report |
| Keyboard remapping | Supported, with some keys unchangeable | Community settings dump; PCGamingWiki |
| Mouse sensitivity (battle/exploration) | Supported | Community settings dump; PCGamingWiki |
| Camera rotation speed | Supported (not applied to mouse operations) | Community settings dump |
| Vertical/Horizontal Camera inversion | Supported | Community settings dump; PCGamingWiki |
| Reset Y-axis option | Supported | Community settings dump |
| Lock-on target switching via scroll wheel | Supported (Standard/Inverted) | Community settings dump |
| Confirm/Cancel via mouse | Supported since update 1.0.4 (Steam version) | Official update notes |
| Button guides showing mouse buttons | Supported since update 1.0.4 (Steam version) | Official update notes |
| Mouse acceleration | Unknown | PCGamingWiki input table (blank) |
| Mouse input in menus | Unknown | PCGamingWiki input table (blank) |
| XInput (Xbox) support | Supported (Xbox button prompts; Impulse Trigger support) | PCGamingWiki |
| DirectInput support | Supported (Directinput button prompts) | PCGamingWiki |
| PlayStation support | Supported (button prompts, motion, light bar, adaptive trigger, DualSense haptics per PCGamingWiki; vibration per PlayStation Store) | PCGamingWiki; PlayStation Store |
| Nintendo support | Partial (button prompts, face button layout, motion sensors per PCGamingWiki; town map button report) | PCGamingWiki; Steam discussion |
| Controller hotplugging | Unknown | PCGamingWiki input table (blank) |
| Automatic KB/M <-> controller switching | Unknown | No documentation found |
| Automatic input-prompt switching | Unknown | No documentation found |
| Simultaneous KB/M + controller input | Unknown; one conflicting community report of stutter | PCGamingWiki (blank); Steam discussion |

## Undocumented / unknown items

- Whether the game uses XInput, DirectInput, or another input API.
- Whether the game can accept simultaneous keyboard and controller input; one unreproduced community report suggests problems when both are connected.
- Controller hotplugging behavior (plug/unplug, reconnect, active device selection).
- Mouse acceleration and mouse cursor behavior in menus.
- Exact default keys for Display Info Screen and Display Map.
- Whether in-game controller rebinding options exist on PC beyond the documented gamepad sensitivity and axis inversion.

## Recommended configurations

The recommendations prefer built-in game settings and Steam Input over external software.

### Keyboard and mouse

1. Use the in-game Keyboard Settings to reassign keys to taste; community suggestions include rebinding attack buttons to 1/2/3 to distinguish them during duels (Hypothesis, community suggestion).
2. Assign mouse buttons to Confirm/Cancel in the Keyboard Settings; since update 1.0.4 (Steam version) this is supported, and button guides will show the assigned mouse buttons.
3. Tune Mouse Sensitivity (battle/exploration) and camera rotation speed (note: camera rotation speed does not apply to mouse operations).
4. Use Vertical/Horizontal Camera options and the Reset Y-axis option to match preferred camera feel.
5. Choose Performance mode if frame rate matters most (max 120 FPS), Graphics mode otherwise (max 60 FPS).

### Controller

1. Prefer the built-in controller support: Xbox controllers via XInput (Impulse Triggers supported), PlayStation controllers via the native path (DualSense vibration, motion, adaptive triggers per public data).
2. For unsupported controller types (for example Nintendo Switch Pro, generic controllers), use Steam Input with a community configuration from SteamInputDB (19 configs exist for this game).
3. If a Steam Input gamepad-emulation configuration is used, prefer one that does not require simultaneous gamepad+mouse input unless the game is confirmed to accept both.

### Switching between keyboard and controller

- No automatic switching is documented; plan to switch the active input device manually.
- If stutter occurs when a keyboard and a controller are connected at the same time (one unreproduced community report), disconnect one of them while testing.

## Manual testing checklist

Perform on a Windows PC (Steam version), with the game running and the display attached.

| Test item | Procedure | Expected observations / pass criteria |
|---|---|---|
| Switch from keyboard to controller | Unplug the keyboard (or disable its input) and connect a controller; start the game with the controller connected | Game uses controller bindings; prompts reflect the controller (verify against known button mappings) |
| Switch back to keyboard | Reconnect the keyboard (or disconnect the controller) and start the game with only the keyboard | Game uses keyboard bindings; default keys work (W/A/S/D move, Y/G/H camera, J/I/L/E/Space/LCtrl/F/Q/LAlt actions) |
| Button prompt changes | Observe prompts in menus and during combat with keyboard, then with controller | Prompts match the active input device (unknown for automatic switching; check at least that prompts correspond to the connected device) |
| Menu navigation | Move through menus (pause menu, town map, shops, character/servant selection) using keyboard and then controller | All menu navigation works with the active input; no lost actions |
| Combat controls | Perform Normal Attack, Heavy Attack, Valor Strike/Noble Phantasm, Evade, Spell/Change Stance, Affinity Technique/Switch Servant, Lock On, Reset Camera in battle with each input | Buttons/sticks/keys produce the expected actions in both modes |
| Camera responsiveness | Rotate the camera with the keyboard (Y/G/H) and with the controller stick, and compare feel; also test camera reset (Q / L2/LT) | Camera responds to input in both modes; reset works; compare with the adjusted camera rotation speed setting |
| Controller disconnect and reconnect | Disconnect the controller (unplug USB or disable Bluetooth) and reconnect it; also test a second controller if available | Game does not crash on disconnect; reconnect is detected (or not) consistently; prompts and bindings update if the game detects the change (unknown) |

## Competing explanations

- Simultaneous keyboard + controller causing stutter: one report says stutter occurs only when both are connected and disappears when the keyboard is disconnected; another says the keyboard hardware/software (or a Windows issue) is the cause. Conflicting, unreproduced; treat as Hypothesis.
- Prompt glyph mismatches (PlayStation glyphs on Xbox controller; Switch Pro town map button): could be device-type detection in the game, Steam Input legacy mode spoofing (which explicitly does not update glyphs), or a mapping error for that controller. Not resolved.
- Mouse settings not applying to mouse operations (camera rotation speed): the settings dump says camera rotation speed "will not be applied to mouse operations", which is direct evidence, not a hypothesis.

## Limitations and unknowns

- No game installation was available in the audit environment; no claim is based on direct observation of the game.
- The exact input API of the game is unknown.
- Mouse acceleration and mouse input in menus are unknown.
- Controller hotplugging, automatic input switching, and prompt override behavior are unknown.
- The conflicting simultaneous keyboard+controller report is unreproduced.
- ProtonDB reports describe keyboard/mouse problems in Steam Deck Proton (Linux) sessions (for example, keyboard/mouse not working in Steam Deck desktop mode, and keyboard input lag). These are Proton-specific reports and are not evidence about native Windows behavior.

## Recommended next experiment

On a Windows PC with the Steam version installed, use the manual testing checklist to answer, in order: (1) whether switching between keyboard and controller works without manual device switching and without stutter when both are connected; (2) whether button prompts follow the active input device; (3) controller disconnect/reconnect behavior; and (4) the exact input API in use (XInput, DirectInput, or other), by observing which device types are accepted natively and which require Steam Input.

## References

- Steam store page: <https://store.steampowered.com/app/1902690/FateSamurai_Remnant/>
- PCGamingWiki game page: <https://www.pcgamingwiki.com/wiki/Fate/Samurai_Remnant>
- SteamDB app page: <https://steamdb.info/app/1902690/>
- ProtonDB game page: <https://www.protondb.com/app/1902690>
- Official update notes: <https://www.koeitecmoamerica.com/fate-sr/update/>
- KOEI TECMO support (no web manual): <https://support.koeitecmo.info/hc/en-us/articles/23394230574617--Fate-Samurai-Remnant-Steam-Is-Web-Manual-instruction-manual-for-this-product-available>
- PlayStation Store (Fate/Samurai Remnant PS4/PS5): <https://store.playstation.com/en-us/product/UP4108-PPSA07421_00-GAME000000000000/>
- StrategyWiki Controls: <https://strategywiki.org/wiki/Fate/Samurai_Remnant/Controls>
- Spottis controls: <https://www.spottis.com/games/fate-samurai-remnant-controls/>
- Magic Game World keyboard controls: <https://www.magicgameworld.com/fate-samurai-remnant-pc-keyboard-controls/>
- Community settings dump (gist, MaxAkito): <https://gist.github.com/MaxAkito/b1f6240517814c99e812f1129ff4bfbe>
- Japanese strategy wiki (controls and recommended settings): <https://syoyougame.jp/fatesr/4402809213>
- SteamInputDB game page (configurations for AppID 1902690): <https://steaminputdb.com/app/1902690>
- Nexus Mods item (PlayStation glyphs on Xbox controller): <https://forums.nexusmods.com/topic/13530348-fatesamurai-remnant-playstation-glyphs-for-the-button-inputs-on-xbox-controller/>
- Steam community discussions:
  - "Can I play it on the keyboard": <https://steamcommunity.com/app/1902690/discussions/0/6553383891355183096/>
  - "Constant stuttering on 4070 + 5 5600x?": <https://steamcommunity.com/app/1902690/discussions/0/3884974596976268117/>
  - "Alternatives for the default key bindings?": <https://steamcommunity.com/app/1902690/discussions/0/3884975615293511133/>
  - "Town Map button for a switch pro controller": <https://steamcommunity.com/app/1902690/discussions/0/6824700612965094834/>
- Steamworks Documentation, Steam Input General Concepts: <https://partner.steamgames.com/doc/features/steam_controller/concepts>
- Steamworks Documentation, Steam Input Gamepad Emulation - Best Practices: <https://partner.steamgames.com/doc/features/steam_controller/steam_input_gamepad_emulation_bestpractices>
- Steamworks Documentation, Legacy Mode Bindings: <https://partner.steamgames.com/doc/features/steam_controller/legacy_mode>
- Steamworks Documentation, Getting Started for Developers (Steam Input API): <https://partner.steamgames.com/doc/features/steam_controller/getting_started_for_devs>
- Microsoft Learn, Comparison of XInput and DirectInput features: <https://learn.microsoft.com/en-us/windows/win32/xinput/xinput-and-directinput>
- Third-party app-info aggregators (Steambase, SRec) for Steam feature flags.
