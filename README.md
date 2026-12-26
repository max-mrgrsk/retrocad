# retrocad

What if you could design a part on an old green terminal? I built **retrocad** for fun as a weekend project with the [Zoo API](https://zoo.dev/docs/developer-tools/api). Pick a model, type what you want to change, and watch it spin.

![retrocad in green CRT mode, with the three Zoo Aquarium projects and the helical planetary gearset](docs/images/retro.jpg)

## Take it for a spin

With Node.js 22.18 or newer, npm and a WebGL 2 browser, you can try all three models without a Zoo account.

```sh
git clone https://github.com/max-mrgrsk/retrocad.git
cd retrocad
npm ci
npm start
```

Open [127.0.0.1:1982](http://127.0.0.1:1982). Use **↑ ↓** to pick a model, **Enter** to open it and **Tab** to take the controls. Try **E** to see just the edges. **Esc** takes you back.

## Make something

Sign in with `zoo auth login` using the [Zoo CLI](https://zoo.dev/docs/developer-tools/cli/manual), then type `/cli` in retrocad. This connects your account and loads your personal projects. Open the gearset and ask Zookeeper to change it.

> Make the gears twice as tall.

The updated model appears alongside the conversation. Edits stay in a local working copy. You can export the editable KCL as a ZIP or take the part with you as a STEP, STL or GLB file.

## Switch to neon

Type `/style neon` to switch from green scanlines and little computer bleeps to cyan, violet and synth sounds. Try `/style retro` to go back, or `/sound off` for some quiet.

![retrocad in neon mode with the Zoo Aquarium robot arm](docs/images/neon.jpg)

## Keyboard shortcuts

| In the terminal | In the 3D view |
| --- | --- |
| **↑ ↓** select a project | **Arrows** orbit |
| **Enter** open or send | **Shift + arrows** pan |
| **/** browse commands | **+ / −** zoom |
| **Tab** enter the view | **Space** pause or resume spin |
| **Shift + Enter** add a line | **E** toggle edges |
| **Esc** cancel or go back | **F** fit the model |

| Try typing | What happens |
| --- | --- |
| `/open 02` | Opens a model by number or name |
| `/new Spacer` | Starts a local draft. Use ← → to browse ideas and Tab to try one |
| `/rename` | Selects the name so you can edit it locally |
| `/back` | Returns to the project list |
| `/ls flange` | Filters the list. Use `/ls` to clear the filter |
| `/org` | Shows projects from your active Zoo organization |
| `/undo` | Restores the previous model and starts a fresh conversation |
| `/export step` | Downloads the model. Also accepts `stl`, `glb` and `zip` |
| `/logout` | Disconnects retrocad and leaves the CLI signed in |

## What stays on your machine

The app starts with local samples. Once you connect, Zoo processes your prompts and project files for [Zookeeper](https://zoo.dev/docs/developer-tools/api/ml/open-a-websocket-to-a-zookeeper-agent-instance) and [CAD modeling](https://zoo.dev/docs/developer-tools/api/modeling/opens-a-websocket-to-a-zoo-kittycad-engine-instance). Even previewing a cloud project can use modeling time. [Zoo usage charges](https://zoo.dev/docs/developer-tools/api/billing) may apply.

Drafts and messages live under `.local/`, excluded from Git. Zoo may retain conversations too. **Keep the server on your own machine.** Anyone with access to the local service can use the configured Zoo account. Avoid shared hosts, tunnels and port forwarding.

[More on login, local storage and development](docs/local.md)

## From the Aquarium

The models in both screenshots come from [Zoo Aquarium](https://zoo.dev/aquarium). The same three projects ship with retrocad.

[Helical Planetary Gearset](https://zoo.dev/aquarium/3e9eee84-c9e9-4e96-a97b-0867d14179d9) · [Robot Arm](https://zoo.dev/aquarium/63e649d5-e3ed-4e55-a310-b81c69daad85) · [PC Fan](https://zoo.dev/aquarium/e11a54c2-7bb8-4bbe-bba9-e6b75d3a67ed)

Kit's little wink comes from the [Kitty CAD Mascot](https://zoo.dev/aquarium/2280c557-6146-4989-ada8-3e0c9eb663ae). The icon is a front view of [Kit's KCL model](https://github.com/KittyCAD/modeling-app/blob/0236d9673ea6176c5d48cf411de13a0ad6e25424/public/kcl-samples-legacy/kitt/main.kcl). The [sample source files](https://github.com/KittyCAD/modeling-app/tree/48c4b0c0cf02cde9a9e41f59aa73ef6459194ff9/public/kcl-samples) and Kit model come from Zoo Design Studio under the [MIT license](NOTICE).

This is a personal project, independent of Zoo. Built with [Three.js](https://threejs.org/), Zoo's [KCL runtime](https://www.npmjs.com/package/@kittycad/kcl-wasm-lib) and IBM Plex Mono.
