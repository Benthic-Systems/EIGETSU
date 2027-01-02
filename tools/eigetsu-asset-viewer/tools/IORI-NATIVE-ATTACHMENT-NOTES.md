# Native Iori pose preview — source-only research

The prototype separates rigid joint-attached prop ranges and their textures from the ordinary body material namespace. It reads a verified local recipe, applies artist-authored attachment transforms, and uses approximate cloth-follow weights for selected reconstructed garment panels. This is not native engine cloth or mounting parity.

The repository contains source and synthetic test fixtures only. No personal paths, pose files, mesh or pixel bytes, trusted review-bundle pins, native pose digests, transport recipe, or private launcher are supplied. The neutral and NP presets remain available only in an independently configured, isolated local review environment. The default configuration deliberately fails closed; a hosted build additionally removes Studio and native-pose markup and disables their activation paths. Do not derive trusted configuration from imported bundle bytes.

Visual acceptance remains outstanding: the prototype loads textures and mounted geometry but has material/cloth/strap deformation defects (#319), and its native pose workflow currently reuses Preview rather than a dedicated Studio UI (#320). These are explicit release blockers; numerical attachment fit and synthetic tests are not visual acceptance. Related milestones: #157, #176, #203.
