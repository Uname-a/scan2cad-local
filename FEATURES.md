<!-- SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary -->
# Scan2CAD Local: features

What the app does now, and what is planned, in order of value. "Engine" means
the work is in Banana Scan (its own repository), "app" means it is here.

## Built

### Scans in
- Drag and drop onto the window, or save into the **Inbox** folder
  (`Documents/Scan2CAD/Inbox`) for hands-off processing. Point Revo Scan's
  export folder there.
- Meshes: **STL, PLY, OBJ** (with its MTL and textures), **3MF**.
- Point clouds: PLY without faces, **ASC, XYZ, PTS**, with nothing to install.
  Normals come from the file or are estimated. The cloud is wrapped into one
  closed skin at the narrowest gap that holds, and the bridged area is
  reported.
- Per scan: a description (material, process, known sizes, what the scanner
  missed) and a tolerance, taken over the defaults.

### Processing
- Check (`scan_qa`, `mesh_inspect`), repair (specks, small holes), alignment
  (`align_auto`), reduction.
- **AI modelling:** a model of your choice drives Banana Scan feature by
  feature, reading its guides, measuring the scan and checking each step.
  - It **predicts what the scanner missed** (bores, undersides, dark or shiny
    spots, broken pieces) from symmetry, repeats and standard sizes, and
    marks those regions *inferred*.
  - It runs at most 70 turns, and is warned to wrap up as the limit nears.
    The verdict pass sends it back once when the target is reached but the
    verdict is still open.
  - An optional **second opinion** model reviews the part against the
    deviation map and suggests corrections.
- **Built-in route** (no AI): mid-section profiles on three axes, extruded,
  joined or intersected, the best kept, with rounds read off the scan.
- **Honest outcome:** done, target reached or not done, with the score
  (share within ±T), the target and every open place. Nothing is rounded up.

### Results
- **STEP** (verified by reading it back), a printable **STL** checked
  independently (watertight, volume), the `.bananascan` project and a
  **report**.
- Pictures: the part from six sides with the scan hidden, the part on the
  scan, and the deviation map.
- **3D view:** turn, zoom and fit, with the part and the scan's points.
- **Live deviation colour map:**
  - The part is coloured by its distance from the scan: green within
    tolerance, warm where the part is too small, cool where it is too big,
    grey where no scan was near (inferred or unscanned).
  - Tolerance and range can be set, with a legend to scale.
  - The shares within tolerance are Banana Scan's own readings.
  - Click the part to read the deviation at a point; the scan's points take
    the same colours.
- **Editable feature tree:**
  - Every feature in order with its number (extrude depth, fillet radius,
    hole diameter …), the sketches' dimensions and the model's parameters.
  - Change them and rebuild: measured and exported again.
  - A change that cannot be built leaves the part as it was.
  - **Back to the part as built** returns to the original.
  - The report lists every change made by hand.

### AI models
- Cloud: OpenRouter, Anthropic, OpenAI, Google Gemini, DeepSeek, xAI,
  Mistral, Groq, or any OpenAI-compatible URL. Frontier models are marked in
  the list. Keys stay in the user profile.
- On this computer: a built-in runner (llama.cpp, Vulkan: NVIDIA, AMD,
  Intel). It also works with Ollama and LM Studio, and reuses models already
  downloaded in LM Studio.
- Model downloads from Hugging Face, checked against their SHA-256, that
  resume where they stopped.
- **Run models on GPU, CPU or Auto:**
  - The app reads the GPU memory, the RAM's size, type and speed, and the
    cores.
  - It estimates each model's speed and the minutes a typical part takes.
  - It picks the best model that does a part in about 30 minutes, run the
    faster way. A larger mixture-of-experts model goes to the CPU when the
    RAM allows.
  - It says why it chose what it did.
- **Context sized to the GPU**, and smaller when other programs hold GPU
  memory.

### Install and setup
- Self-contained installers: Windows (NSIS), Linux (AppImage, .deb). They
  carry Chromium, Node, the engine and the runner.
- **AI model setup during installation** (Windows), or on first start
  (Linux, silent installs):
  - Choose this computer, a cloud provider, or not now.
  - The local runner and whether the GPU's driver lets it use the GPU. When
    it does not, a link to the driver, and models run on the CPU until then.
  - GPU, CPU or Auto, and the model: downloaded, checked and put in use.
  - All of it changeable later in Settings → AI model (**Run the setup
    again**).
- Private by design: the service and the engine listen on 127.0.0.1 only.
  Requests with a foreign Host or Origin are refused.

### Licensing
- The app is proprietary. Banana Scan stays AGPL as a separate program, its
  complete source in every installer. Third-party notices are generated at
  build.

## Planned, in order of value

| # | Feature | Where | Notes |
|---|---|---|---|
| 1 | **Instructions after a run**: "make that hole 8 mm", "add the missing fillet" | app | The model continues from the saved project for a few turns. Builds on the feature tree. |
| 2 | **Check the axes before modelling** (like QuickSurface's Quick Align) | app | Show the part's coordinate system after alignment; flip or confirm it. |
| 3 | **Hints painted on the scan**: "a Ø8 bore", "ignore this", "symmetric here" | app | Interactive selection in the 3D view, taken as facts by the model. |
| 4 | **Dimensions and parameters on the built-in route** | app | So parts without AI get a useful feature tree too. |
| 5 | **Measure in the 3D view**: distance, radius, angle | app | On the scan or on the part. |
| 6 | **Prepare-scan panel**: reduce, smooth, fill holes, clipping box, de-feature | app | With a preview, before the run. |
| 7 | **Inspection report as a PDF** | app | Colour map, callouts, target. |
| 8 | **Open scans from the file manager** (double-click, "Open with") | app | File associations in the installers. |
| 9 | **Faster large models on GPU + RAM** | app | Keep a mixture of experts' experts in RAM and the rest on the GPU (`--n-cpu-moe`). |
| 10 | **RAM speed read on Linux and macOS** | app | Today it is assumed there. |
| 11 | **Code-signed installers** | app | No SmartScreen warning. |
| 12 | **More languages** | app | Revo Design ships ten. |
| 13 | **Merge several scans of one part** | engine | Align and merge scans of each side. |
| 14 | **IGES export** | engine | Needs kernel work: the CAD kernel library writes STEP and STL only. |
| 15 | **Unroll and flatten**, sheet-metal flat patterns to DXF | engine | |
| 16 | Roll sketches onto surfaces; planes along a path | engine | |
| 17 | Curvature shading of the scan; Class A and feature-aligned automatic surfaces | engine | |
| 18 | PTX import (long-range scanners) | app/engine | |
| 19 | A measured comparison of local and cloud models on reference parts | app | To recommend models by evidence, not by size. |

The comparison with Revo Design behind most of this list: the "Scan2CAD vs
Revo Design" page (Revo Design's 51 published features matched against
Banana Scan: 33 have, 12 partial, 6 missing).
