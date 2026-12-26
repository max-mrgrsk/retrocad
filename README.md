<p align="center">
  <picture>
    <source media="(prefers-reduced-motion: reduce)" srcset="docs/images/retrocad.png">
    <img src="docs/images/retrocad.gif" width="100%" alt="retrocad. Kit at a glowing green terminal beside a spinning PC fan. The prompt says /open PC Fan.">
  </picture>
</p>

<p align="center">
  <strong>A little love letter to the <a href="https://zoo.dev/docs/developer-tools/api">Zoo API</a></strong><br>
  I wanted a CAD terminal straight out of 1982. Zoo made it a weekend project.<br>
  Tell Zookeeper what to change, spin the part in 3D and export a STEP file.
</p>

<p align="center">
  <a href="#quick-start">Quick start</a> &nbsp;·&nbsp;
  <a href="#change-a-part">Change a part</a> &nbsp;·&nbsp;
  <a href="#keyboard">Keyboard</a> &nbsp;·&nbsp;
  <a href="docs/local.md">Local setup</a>
</p>

## Quick start

You'll need **Node.js 22.18+**, npm and a browser with WebGL 2. All three samples work without a Zoo account.

```sh
git clone https://github.com/max-mrgrsk/retrocad.git
cd retrocad
npm ci
npm start
```

Open [127.0.0.1:1982](http://127.0.0.1:1982), type `/open PC Fan` and hit <kbd>Enter</kbd>. Once the fan appears, press <kbd>Tab</kbd> to take the controls. Try <kbd>E</kbd> to see the edges of each blade. Press <kbd>Tab</kbd> again to get back to the prompt.

<p align="center">
  <a href="docs/images/retro.jpg"><img src="docs/images/retro.jpg" width="49%" alt="The helical planetary gearset in retrocad’s green CRT theme"></a>
  <a href="docs/images/neon.jpg"><img src="docs/images/neon.jpg" width="49%" alt="The robot arm in retrocad’s cyan and violet neon theme"></a>
</p>

<p align="center">
  <code>/style retro</code> for green scanlines and bleeps &nbsp;·&nbsp;
  <code>/style neon</code> for cyan, violet and synths<br>
  <sub>Late night? <code>/sound off</code></sub>
</p>

## Change a part

Run `zoo auth login` in your shell with the [Zoo CLI](https://zoo.dev/docs/developer-tools/cli/manual). Back in retrocad, type `/cli` to connect your account. Open the **Helical Planetary Gearset** and give Zookeeper a dimension to change.

> Make all the gears 10 mm tall. Keep the tooth counts the same.

Zookeeper updates the [gearset's KCL file](samples/planetary-gearset/main.kcl) and Zoo's modeling engine rebuilds the gears. Turn the model sideways to see the difference between 5 mm and 10 mm. Edits go into a local copy. Type `/undo` to go back or `/export step` to keep the result.

My favorite part? Zoo put all that behind an API, so I had time to get the cursor glow just right.

Want to build your own? Here's [how retrocad talks to Zookeeper](server/zoo.mjs) and [how it gets a 3D model back](server/visual.mjs).

## Keyboard

Use <kbd>↑</kbd> <kbd>↓</kbd> to skim the projects and <kbd>Enter</kbd> to open one. Press <kbd>/</kbd> at the prompt to see commands as you type.

<details>
<summary><strong>Keyboard shortcuts and slash commands</strong></summary>

| At the prompt | In the 3D view |
| --- | --- |
| <kbd>↑</kbd> <kbd>↓</kbd> Select a project | <kbd>Arrows</kbd> Orbit |
| <kbd>Enter</kbd> Open or send | <kbd>Shift</kbd> + arrows to pan |
| <kbd>Shift</kbd> + <kbd>Enter</kbd> Add a line | <kbd>+</kbd> <kbd>−</kbd> Zoom |
| <kbd>Tab</kbd> Enter 3D or complete a command | <kbd>Space</kbd> Pause or resume rotation |
| <kbd>/</kbd> Browse commands | <kbd>E</kbd> Toggle edges |
| <kbd>Esc</kbd> Cancel or go back | <kbd>F</kbd> Fit the model |

| Command | What it does |
| --- | --- |
| `/open 02` | Open by number or name. Try `/open Robot Arm`. |
| `/new Spacer` | Start a draft. Browse ideas with ← → and press Tab to try one. |
| `/rename` | Edit the selected project's local name. Press Enter to save. |
| `/back` | Return to the project list. |
| `/ls fan` | Filter by name. Use `/ls` to clear the filter. |
| `/org` | Browse your active Zoo organization's projects. |
| `/undo` | Restore the previous model and start a fresh conversation. |
| `/export zip` | Save the editable KCL files. Use `/export glb` for the mesh. |
| `/export step` | Export a STEP file through Zoo. Also accepts `stl`. |
| `/logout` | Disconnect retrocad and leave the CLI signed in. |

</details>

## Local files and Zoo

The samples load from disk. Drafts and messages live in `.local/`, which Git ignores. Once you connect, Zoo processes prompts and project files for [Zookeeper](https://zoo.dev/docs/developer-tools/api/ml/open-a-websocket-to-a-zookeeper-agent-instance) and [modeling](https://zoo.dev/docs/developer-tools/api/modeling/opens-a-websocket-to-a-zoo-kittycad-engine-instance). Zoo may retain conversations. Even previewing a cloud project can use modeling time and [incur charges](https://zoo.dev/docs/developer-tools/api/billing).

**Keep the server on your own machine.** Anyone who can reach it can use the connected account. Avoid shared hosts, tunnels and port forwarding. [More on login, storage and development](docs/local.md).

## From the Aquarium

The banner animates the blades of the [PC Fan](https://zoo.dev/aquarium/e11a54c2-7bb8-4bbe-bba9-e6b75d3a67ed). The screenshots show the [Helical Planetary Gearset](https://zoo.dev/aquarium/3e9eee84-c9e9-4e96-a97b-0867d14179d9) and [Robot Arm](https://zoo.dev/aquarium/63e649d5-e3ed-4e55-a310-b81c69daad85). All three ship with retrocad and come from [Zoo Aquarium](https://zoo.dev/aquarium).

The little computer is [Kit](https://zoo.dev/aquarium/2280c557-6146-4989-ada8-3e0c9eb663ae), drawn from the front of [the original KCL model](https://github.com/KittyCAD/modeling-app/blob/0236d9673ea6176c5d48cf411de13a0ad6e25424/public/kcl-samples-legacy/kitt/main.kcl). Kit and the [sample source files](https://github.com/KittyCAD/modeling-app/tree/48c4b0c0cf02cde9a9e41f59aa73ef6459194ff9/public/kcl-samples) come from Zoo Design Studio under the [MIT license](NOTICE).

retrocad is a personal project, independent of Zoo. Built with [Three.js](https://threejs.org/), Zoo's [KCL runtime](https://www.npmjs.com/package/@kittycad/kcl-wasm-lib) and [IBM Plex Mono](https://github.com/IBM/plex).
