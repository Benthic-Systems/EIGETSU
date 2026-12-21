# Permission and Modding Policy Review 001: Community Enhancement Project for Fate/Samurai Remnant (PC)

| Field | Value |
|---|---|
| Report ID | research-permission-modding-policy-001 |
| Date | 2026-12-16 |
| Game edition/build | Fate/Samurai Remnant, Steam AppID 1902690, installed build 15597839 |
| Platform | Windows PC (Steam) |
| Status | Read-only research, draft for owner review |
| Companion reports | [Shader inventory 001](shader-inventory-triage-001.md), [RenderDoc preparation 001](renderdoc-capture-preparation-001.md), [Katana ecosystem audit](katana-engine-ecosystem-audit-001.md) |
| Scope | EULA review, feature mapping, permission channel research, and an inquiry draft |

Evidence labels follow [research/README.md](README.md): **Verified**, **Strongly supported**, **Hypothesis**, **Unknown**, **Disproven**. This report does not make legal conclusions. Whether a described activity is permitted is a question for the project owner, with legal advice if desired.

## Executive summary

- **The Steam EULA prohibits modifying or altering the Product, combining it with other software, public transmission without express written approval, and reverse engineering or analysis.** It also prohibits acts Koei Tecmo deems inappropriate, acts that facilitate any prohibited act, and acts Koei Tecmo determines may fall under a prohibited act. **Verified** from the EULA text.
- **There is no published modding policy specific to Fate/Samurai Remnant.** The only published fan-content policy that names the game is Koei Tecmo's video/image posting guideline, which prohibits posts showing "unauthorized modification" of its games. It is not a permission to modify. **Verified** for the guideline text and the game's listing in it.
- **No official channel is designated for mod permission.** Game support is technical only and states that it does not accept game ideas. The licensing business form is the only formal licensing route, and it is oriented to commercial partners. The corporate contact page is a general route. Whether any of these would accept a non-commercial community project inquiry is **Unknown**.
- **Written authorization can be requested in principle.** The EULA itself conditions public transmission on "Koei Tecmo's express written approval", so written approval is a mechanism the EULA recognizes. Whether it will be granted is **Unknown**. **Verified** for the textual mechanism.
- **The features split into two groups.** External settings and Steam Input configuration do not modify the Product. Injection, runtime patching, file replacement, shader work, and upscaler integration do modify it and also combine it with other software.
- **Several rights holders are involved.** The EULA names Koei Tecmo and Notes Co., Ltd. (TYPE-MOON), and the official copyright notice also credits Aniplex for production cooperation. Any authorization may need more than one party. **Verified** for the notices; the consent process is **Unknown**.
- **Recommendation:** continue only with non-modifying work (documentation, supported settings, Steam Input layouts, measurement, visual comparison). Request written permission before any runtime modification, asset replacement, or distribution of an injecting plugin. Frame the inquiry as a permission question, not an unsolicited game idea.

## 1. Sources and method

This is official-source research only. No game executable was read, no shader was analyzed, no process was launched or hooked, and no files were modified. No form, email, or inquiry was submitted.

Sources reviewed on 2026-12-16:

| Source | URL |
|---|---|
| Fate/Samurai Remnant License Agreement (Steam EULA) | <https://store.steampowered.com/eula/1902690_eula_0> |
| Steam store page, AppID 1902690 | <https://store.steampowered.com/app/1902690/FateSamurai_Remnant/> |
| Koei Tecmo America customer support | <https://www.koeitecmoamerica.com/support/> |
| Koei Tecmo Europe customer support | <https://www.koeitecmoeurope.com/support/> |
| Koei Tecmo Holdings contact page | <https://www.koeitecmo.co.jp/e/inquiry/inquiry.html> |
| Koei Tecmo Holdings "Other Inquiries" | <https://www.koeitecmo.co.jp/e/inquiry/other/> |
| Koei Tecmo Games licensing opportunities (English) | <https://www.gamecity.ne.jp/license/en/index.html> |
| Licensing business contact form (English) | <https://www.gamecity.ne.jp/form/license_en> |
| Koei Tecmo video/image posting guideline (Japanese) | <https://www.gamecity.ne.jp/info/videopolicy.html> |
| Koei Tecmo Games support/inquiry page (Japanese) | <https://www.gamecity.ne.jp/support/inquiry/> |
| TYPE-MOON copyright and derivative work guideline | <https://www.typemoon.com/copyright> |

Japanese quotations include the original text and a working translation. Translations are the author's and are not official.

## 2. The applicable EULA

### 2.1 Document identity

Fate/Samurai Remnant's Steam page is governed by a third-party "Fate/Samurai Remnant License Agreement" provided by Koei Tecmo. Key structural facts:

- It is governed by the laws of Japan (Section 9(2)).
- The English version prevails over other language versions (Section 9(3)).
- Disputes are submitted to the Tokyo District Court in the first instance (Section 9(4)).
- It is a license, not a sale: "The Product is licensed, not sold, for your use" (Section 1(2)).
- The granted right is for personal use on one computer: "install the Product on only one (1) computer and use the Product solely for your personal use" (Section 1(3)).

All four points are **Verified** from the EULA text.

### 2.2 Relevant clauses

Quotations are kept to the clause fragment needed to explain each restriction. Section 2 is the Prohibited Actions list.

| Topic | Quoted clause | What the clause addresses | Evidence |
|---|---|---|---|
| Modifying the game | "except as otherwise expressly provided herein, copy, modify, alter or transfer the Product" | Any modification or alteration of the Product, including its files or running copy | **Verified** for the text |
| Combining with other software | "combine the Product with any other software" | Running or integrating other software together with the Product | **Verified** for the text |
| Reverse engineering and analysis | "reverse engineer, derive source code, modify, decompile, disassemble or otherwise analyze the Product" | Analysis of the Product, from decompilation to "otherwise analyze" | **Verified** for the text |
| Public distribution | "transmit or make ready to be transmitted to the public the Product in whole or in part via the internet or any other method without Koei Tecmo's express written approval" | Publishing the Product, or any part of it, without written approval | **Verified** for the text |
| Written authorization | "without Koei Tecmo's express written approval" | The EULA explicitly contemplates written approval as a gate | **Verified** for the text |
| Facilitation | "directly or indirectly, evoke or facilitate any of acts listed in the preceding items" | Tools, instructions, or distribution that enable a prohibited act | **Verified** for the text |
| Catch-all discretion | "conduct any other acts that Koei Tecmo deems to be inappropriate" | Koei Tecmo reserves judgment beyond the listed items | **Verified** for the text |
| Second catch-all | "conduct any act that Koei Tecmo reasonably determines falls under or possibly falls under any of the preceding items" | Acts that may fall under the list | **Verified** for the text |
| Breach | "breach any terms and conditions hereof" | Any breach is itself a prohibited action | **Verified** for the text |
| Warranty exclusion | "your modification or alteration of the Product or combination of the Product and any other product" | Modified or combined installs lose the Section 3 warranty remedy | **Verified** for the text |
| Termination | "Koei Tecmo may immediately terminate the license hereunder in case of your breach hereof" | License termination for breach | **Verified** for the text |
| Support | "customer support for the Product only for the period of three (3) years from its commercial launch date" | A limited support window, with no guarantee of an answer | **Verified** for the text |

Additional observations:

- The public-transmission clause covers the Product "in whole or in part". Distributing modified game content or derivative assets may fall within that wording. That is a reading of the text, not a legal conclusion.
- The combination clause is broad. It does not define "any other software", so its reach over overlays, input mappers, or driver features is **Unknown** without interpretation by Koei Tecmo or counsel.
- The Japanese support page states that proposals are declined and discarded. The relevant text is: "弊社ではお客様からの企画やご提案（企画書、デザイン、シナリオ等）につきましては、辞退させていただいております。お客様から企画書等をご送付いただいた場合には、廃棄または削除させていただきます。" Translation: "We decline plans and proposals from customers (planning documents, designs, scenarios, and so on). If a planning document is sent to us, it will be discarded or deleted." This is directly relevant to how an inquiry should be framed. **Verified** for the text.

### 2.3 Rights holders

Section 1(1) states that rights are owned by "Koei Tecmo Games Co., Ltd." or its licensors, "or Notes Co.,Ltd. (which are Koei Tecmo's business partner)". The official video guideline gives the Fate/Samurai Remnant copyright line as:

> "©TYPE-MOON/コーエーテクモゲームス All rights reserved. 制作協力 アニプレックス"

Translation: "©TYPE-MOON/Koei Tecmo Games. All rights reserved. Production cooperation: Aniplex."

Notes Co., Ltd. is the corporate entity associated with TYPE-MOON. The practical consequence is that any permission request may involve Koei Tecmo, TYPE-MOON, and possibly Aniplex. Which party can authorize what is **Unknown** and should be part of the inquiry.

## 3. Feature mapping against the EULA

### 3.1 Distinguishing the kinds of activity

Three categories are used below:

- **External setting:** the user changes an option in the game, the graphics driver, Steam, or Windows. No software is added to the Product and no game file or memory is changed.
- **Combining software:** another software component runs together with the Product, typically by injection, hooking, or an overlay.
- **Modifying the Product:** files, assets, shaders, or the running memory image of the Product are changed.

External settings sit outside the modification clauses on a plain reading, though the breadth of the combination clause is a separate question. Combining and modifying activities fall within the EULA's language on its face, and the remaining question is whether Koei Tecmo would authorize them.

### 3.2 Feature-by-feature assessment

| Feature | What it involves | Potentially relevant EULA provisions | Assessment |
|---|---|---|---|
| Anti-aliasing enhancements, in-game toggle | External setting | None beyond normal use | **Verified** as a supported mechanism. No permission issue. |
| Anti-aliasing, driver override and DSR/DLDSR | External setting in the GPU control panel | The combination clause is broad, but a driver setting is not software combined into the Product | **Strongly supported** as external. Practical risk: community reports associate driver AA overrides with a cutscene-skipping bug. |
| Anti-aliasing, post-process injection (for example ReShade SMAA) | DLL injection and D3D11 hooking | Modify/alter, combine, reverse engineer or otherwise analyze, facilitate | Requires permission or legal review. |
| Anti-aliasing, engine-level shader work | Shader analysis and replacement | All of the above plus the analysis clause | Requires permission. Also constrained by the Task 004 closure. |
| ReShade-based visual enhancements | Injection plus preset distribution | Modify/alter, combine, facilitate | Requires permission. Preset distribution alone does not distribute the Product, but the injector does combine software. |
| DLAA and DLSS integration | Injection or engine patch, pipeline analysis, NVIDIA runtime libraries | Modify/alter, combine, analyze, facilitate | Requires permission, and also NVIDIA's own license terms for its libraries. |
| Texture replacement packs | Replacing game assets, sometimes redistributing derived assets | Modify/alter, copy, public transmission "in whole or in part", combine (loader) | Requires permission. Asset rights add a separate layer. |
| Lighting and shadow improvements | Ranges from config tweaks to shader or engine changes | None for supported settings; modify/alter and analyze for shader work | Method dependent. Shader-level work requires permission. |
| Keyboard and controller enhancements | External remapping, or in-process input hooks | None for external remapping; modify/alter and combine for hooks | Method dependent. External remapping is the supported route. |
| External configuration and Steam Input improvements | Guides, config files, Steam Input layouts | None for documented settings. Undocumented registry edits are a gray area. | Proceed for documented settings and Steam Input. |

Explanations:

- **Anti-aliasing.** This is not one feature but at least four implementation routes with very different EULA exposure. The in-game toggle and driver-level supersampling involve no change to the Product. ReShade or engine-level AA does. A project that only documents the first group has a very different permission profile from one that ships an injector.
- **ReShade.** ReShade is third-party software that loads into the game process. Even a preset made entirely of original shader code depends on that injection to run. Distribution of the preset and distribution of an injecting plugin are different acts.
- **DLAA and DLSS.** These require access to motion vectors, depth, and jitter, which means reading and redirecting the render pipeline. They also bundle NVIDIA components under NVIDIA's terms. This is the most invasive graphics option in the list.
- **Texture replacement.** Even a texture pack containing no original game art changes the Product's content. If any replacement is derived from an extracted game texture, the public-transmission clause is also engaged. The project's existing principle of never redistributing game assets remains necessary.
- **Lighting and shadows.** If the change is a documented setting, it is external. If it is an engine or shader change, it is a modification. The owner should specify the intended method before classifying it.
- **Input.** Controller remapping through Steam Input, the game's own settings, or an OS-level tool does not modify the Product. A DLL that hooks input does.
- **External configuration.** Writing a guide or sharing a Steam Input layout is documentation and configuration. Editing undocumented registry values changes the Product's behavior even without adding code, so it is best treated as a gray area rather than a clearly external setting.

**Uncertainty common to all rows:** the EULA's application to a given activity is ultimately a legal question. The table records which clauses are textually relevant, not whether an activity is lawful.

## 4. Permission channels

### 4.1 Official channels found

| Channel | Official purpose | Fit for a permission request | Evidence |
|---|---|---|---|
| Koei Tecmo America support: <https://www.koeitecmoamerica.com/support/> | Technical game support, contact form | Poor. It states it is "FOR TECHNICAL SUPPORT ONLY" and that representatives "do NOT accept game ideas". | **Verified** |
| Koei Tecmo Europe support: <https://www.koeitecmoeurope.com/support/> | Technical game support, contact form, with Business and Press tabs | Poor for the game support form. The separate business inquiry tab is **Unknown** in routing. | **Verified** for the page; routing **Unknown** |
| Koei Tecmo Holdings contact: <https://www.koeitecmo.co.jp/e/inquiry/inquiry.html> | General corporate inquiries, including an "Other Inquiries" category | Possible routing request. Whether it reaches the right team is **Unknown**. | **Verified** for the page |
| Licensing business: <https://www.gamecity.ne.jp/license/en/index.html>, form <https://www.gamecity.ne.jp/form/license_en> | Licensing of Koei Tecmo content to business partners | The only formal licensing route. The form asks for a company name, company URL, and budget, so it is oriented to commercial proposals. Fit for a non-commercial individual project is **Unknown**. | **Verified** for the page and form fields |
| Video/image posting guideline: <https://www.gamecity.ne.jp/info/videopolicy.html> | Fan-content policy for posting videos and images | Not a permission route. Fate/Samurai Remnant is listed, but the guideline prohibits posts of unauthorized modification. | **Verified** |
| TYPE-MOON copyright guideline: <https://www.typemoon.com/copyright> | TYPE-MOON derivative work guidance | Not a permission route for game modification. It permits certain fan works and prohibits copying game assets. | **Verified** |

### 4.2 The published fan-content policies

**Koei Tecmo video/image posting guideline.** Fate/Samurai Remnant appears in the list of titles permitted for video and image posting, with spoiler restrictions. The guideline's prohibited items include:

> "チート、不正アクセス、不正な改造または当社が禁止する方法で当社ゲームをプレイしている投稿"

Working translation: "Posts in which our game is played with cheats, unauthorized access, unauthorized modification, or methods prohibited by us."

The same list prohibits posts that modify or adapt the game's characters or story. The guideline therefore permits ordinary gameplay footage but explicitly excludes footage of unauthorized modification. It neither authorizes mods nor provides a review process for them. **Verified** for the text; its relationship to installed (non-posted) mods is **Unknown**.

**TYPE-MOON copyright guideline (revised 2021-08-25).** It addresses fan works such as doujinshi and doujin games, prohibits copying in-game images, video, music, and voice data, and states that the company does not accept unsolicited ideas or proposals. It does not address modifying the game software. **Verified** for the text.

### 4.3 Is there a route for a non-commercial community project?

- **No dedicated route was found.** No modding policy, mod submission process, or community license for Fate/Samurai Remnant was published by Koei Tecmo. **Verified** for the official pages checked; **Unknown** whether an internal policy exists.
- **The licensing form is the closest formal channel**, because it exists to discuss use of Koei Tecmo content. Whether it accepts an individual, non-commercial request is **Unknown**.
- **The corporate contact page is a reasonable fallback** for asking to be routed. Whether it will route a licensing question is **Unknown**.
- **Support is not the right channel.** The English support page states that it is technical support only and does not accept game ideas, and the Japanese support page states that proposals are declined and discarded. Sending a detailed mod proposal there risks it being discarded unread. **Verified** for the stated policies.
- **The support window is a further limitation.** The EULA states support is provided for three years from commercial launch. The official video guideline lists the Fate/Samurai Remnant release as 2023/09/28. As of 2026-12-16, that three year period appears to have elapsed. **Strongly supported** by a plain comparison of two official documents; it is not a legal conclusion.

### 4.4 Written authorization

The EULA uses the phrase "express written approval" in the public-transmission clause, so a written approval is a concept the license recognizes. No published procedure for requesting it was found. A request should therefore be clear, self-contained, and routed to licensing or corporate contact rather than support. The EULA also prohibits "repeatedly" making the same or similar inquiries, so a single well-prepared request is preferable to multiple messages. **Verified** for the clause and the caution against repeated inquiries.

## 5. Draft permission inquiry

The draft below is written as a permission question, not as a game idea or design proposal, given the stated policies on unsolicited proposals. Placeholders are in brackets. It has not been sent.

> **Subject: Permission inquiry for a free, non-commercial community enhancement project, Fate/Samurai Remnant (PC, Steam AppID 1902690)**
>
> Dear Koei Tecmo Games,
>
> My name is [name], and I represent [project], a free, non-commercial, open-source community project for Fate/Samurai Remnant on PC. Project page: [URL]. The project is intended for players who already own the game. It would not include or distribute any original game assets, and it would not bypass DRM or copy protection.
>
> I am writing to ask whether Koei Tecmo Games would be willing to authorize:
>
> 1. Development of a free community enhancement plugin that runs alongside a legitimately purchased Steam copy.
> 2. Graphics improvements (for example anti-aliasing, post-processing, and optional upscaling such as DLAA where technically feasible) and input improvements.
> 3. Testing on a personally purchased copy, on my own hardware.
> 4. Distribution of the plugin's original source code and builds, together with required third-party components under their own licenses.
> 5. Optional, separate texture replacement packs that contain no original game assets and are not required to use the plugin.
>
> I would also appreciate clarification on:
>
> - Whether Koei Tecmo would authorize such a project in writing, or whether a license or approval procedure exists.
> - What conditions would apply (for example non-commercial use, attribution, content review, or removal on request).
> - Whether other rights holders, such as TYPE-MOON or Aniplex, would also need to approve, and how that is coordinated.
> - Which department or address is the correct contact for this kind of request.
>
> I understand that the Fate/Samurai Remnant License Agreement restricts modification, combination with other software, public transmission, and analysis of the Product, and that no permission exists by default. I am therefore asking before any public release of modification features. I am glad to provide a detailed technical description, to follow a review process, or to limit the project to activities Koei Tecmo permits.
>
> Thank you for your time.
>
> Sincerely,
> [name]
> [email]
> [project URL]

Notes for the owner before sending:

- Send it once, through one channel, and record the date and any reply.
- Do not attach a design document or request specific feature ideas. Both Koei Tecmo and TYPE-MOON state that unsolicited proposals are not accepted.
- Do not promise that the project will be open source in a particular way before the license team considers it.
- Keep it non-commercial. The EULA separately prohibits commercial exploitation.
- If a Japanese version is needed, have it prepared or checked by a competent translator rather than machine translation.

## 6. Recommended path forward

### 6.1 Activities that can proceed through documented, supported mechanisms

| Activity | Basis | Constraint |
|---|---|---|
| Documentation and guides for in-game settings | Uses the game as shipped | Do not copy game assets |
| Steam Input layouts and external controller configuration | Valve's documented input layer, no game modification | Keep it separate from the game files |
| In-game AA toggle, resolution, and other menu settings | Supported settings | None beyond normal use |
| Driver-level DSR/DLDSR and AA experiments for local testing | External settings, no Product modification | Do not distribute modified game content. The cutscene bug risk is documented. |
| Visual A/B screenshots and PresentMon measurements | Non-injecting observation | Confirm the active resolution first |
| Reading official documentation and recording findings | Public sources | Attribution required |

These activities produce useful work without adding software to the game or changing its files.

### 6.2 Activities that require explicit permission or further legal review

| Activity | Why |
|---|---|
| Any injected plugin (ReShade, Special K, 3DMigoto, custom DLL) | Combines software with the Product and modifies the running process |
| Runtime memory patching, such as the resolution patch | Modifies the Product in memory |
| DLAA/DLSS integration | Requires pipeline analysis, injection or patching, and NVIDIA runtime licenses |
| Texture replacement packs | Modifies assets and may involve derivative content |
| Shader-level lighting and shadow changes | Requires analysis and modification |
| Distribution of a plugin that enables modification | May facilitate prohibited acts under the EULA's facilitation clause |
| Public distribution of modified assets or derived content | Engages the public-transmission clause |

### 6.3 Decision sequence

1. Decide the project identity: an external configuration and documentation toolset, or a runtime modification.
2. If it is a runtime modification, send the inquiry before any public release, and do not distribute injection-based work while waiting.
3. If it is external only, proceed with the supported mechanisms above and document that no game files are changed.
4. Record any reply, and do not send repeated similar inquiries.
5. Keep the repository free of game assets and of any extracted content.
6. If a reply is unclear or grants only partial permission, obtain clarification in writing before relying on it.

### 6.4 Assessment

The EULA does not leave room for an assumption of permission. It prohibits modification and combination, reserves broad discretion to Koei Tecmo, and includes a facilitation clause. The owner's practical choice is between:

- **A supported external toolset**, which can proceed now, and
- **A runtime enhancement project**, which should wait for written permission.

Non-modifying research, documentation, and measurement are compatible with both paths.

## 7. Uncertainties and limitations

- Whether metadata-only inspection of game files falls under "otherwise analyze" remains **Unknown**, as recorded in the shader inventory report.
- Whether the combination clause reaches driver settings, overlays, or input mappers is **Unknown** and is an interpretive question.
- Whether Koei Tecmo will answer, and whether it would consider a non-commercial request through its licensing form, is **Unknown**. The EULA states that it may not answer an inquiry.
- Whether TYPE-MOON or Aniplex consent is required for a given change is **Unknown**.
- No informal tolerance should be inferred from the existence of community mods. Existing mods are evidence that they exist, not evidence of authorization.
- The EULA and policies may change. The URLs in this report were checked on 2026-12-16.
- This report is not legal advice, and it states no conclusion about legality.

## 8. Recommended next experiment

**Question:** can a written permission request be routed to the right Koei Tecmo team, and what conditions would it impose?

**Proposed steps, for the owner to decide:**

1. Choose one channel, preferably the licensing business form when a project URL exists, or the corporate "Other Inquiries" page if only a routing question is being asked.
2. Send the Section 5 draft once, with no design document attached.
3. Record the date, channel, and any response in the project registry.
4. Continue only the non-modifying work listed in Section 6.1 while awaiting an answer.
5. If no permission is obtained, keep the project as an external toolset and do not distribute runtime modification components.

## References

All URLs accessed 2026-12-16.

- Fate/Samurai Remnant License Agreement (Steam EULA): <https://store.steampowered.com/eula/1902690_eula_0>
- Steam store page, AppID 1902690: <https://store.steampowered.com/app/1902690/FateSamurai_Remnant/>
- Koei Tecmo America support: <https://www.koeitecmoamerica.com/support/>
- Koei Tecmo Europe support: <https://www.koeitecmoeurope.com/support/>
- Koei Tecmo Holdings contact: <https://www.koeitecmo.co.jp/e/inquiry/inquiry.html>
- Koei Tecmo Holdings "Other Inquiries": <https://www.koeitecmo.co.jp/e/inquiry/other/>
- Koei Tecmo Games licensing opportunities: <https://www.gamecity.ne.jp/license/en/index.html>
- Licensing business contact form (English): <https://www.gamecity.ne.jp/form/license_en>
- Koei Tecmo video/image posting guideline: <https://www.gamecity.ne.jp/info/videopolicy.html>
- Koei Tecmo Games support/inquiry page: <https://www.gamecity.ne.jp/support/inquiry/>
- TYPE-MOON copyright and derivative work guideline: <https://www.typemoon.com/copyright>
- Companion report, shader inventory: [shader-inventory-triage-001.md](shader-inventory-triage-001.md)
- Companion report, inspection routes: [renderdoc-capture-preparation-001.md](renderdoc-capture-preparation-001.md)
- Companion report, ecosystem audit: [katana-engine-ecosystem-audit-001.md](katana-engine-ecosystem-audit-001.md)
