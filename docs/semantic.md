# Optional local theme suggestions

An editor looking at “Could I unlock the app with a fingerprint?” can discover a theme called “Biometric login for mobile users” even when there are few matching words. The model proposes related work for review. **Only an editor can accept these suggestions.** The [automatic grouping rules](classification.md) work independently.

## Enable on a server

Run these commands from the project root with Node 24. Install the app's normal dependencies separately. The first two commands require access to the public npm registry and Hugging Face model repository respectively.

```sh
npm --prefix semantic ci --ignore-scripts
npm --prefix semantic run provision
npm --prefix semantic test
```

The provisioner verifies each file against the [pinned manifest](../semantic/artifacts.js). Running it again verifies existing files and downloads only missing files. If an existing file fails verification, the provisioner stops without overwriting it. Inspect the suspect file and set it aside before retrying.

Set `HEARDOFTEN_SEMANTIC=1` on the server process and restart it. For example, from PowerShell after building the app, use the following commands for the local demo.

```powershell
$env:HEARDOFTEN_SEMANTIC = '1'
npm run demo
```

For team service, keep the usual `npm start` command and production settings. Set `HEARDOFTEN_SEMANTIC=0` and restart to turn the model off. If optional packages or weights are unavailable, the server warns at startup and keeps the automatic rules active. Check the server log for “Local semantic suggestions enabled.” after provisioning.

Open an unlinked, unarchived report in Feedback with editing access. **Possible matches** combines the rule-based and model results. A reason mentioning “Similar meaning” identifies model evidence. Review the original report, then choose **Link** to accept a match.

To find a new shared issue, open **Themes → Find related reports**. The review compares up to 80 recent eligible reports. Read the original quotes, uncheck any outliers and create a theme only for the reports that describe the same work.

For a disconnected environment, provision in the build stage on a compatible platform. Include the `semantic` sources, its own `node_modules` and its hidden `.models` directory in the private deployment. Keep those directories outside the static web root. The packages and weights are excluded from Git.

## Runtime boundaries

- [The server wrapper](../server/semantic.js) starts one Node worker when enabled. The [worker](../semantic/worker.js) uses a single CPU thread for inference and disables fetch. It reads local model files. The provisioner is a separate executable. No model API or inference credential is involved.
- Ranking receives only a feedback title and text, and each theme's ID, title, description and up to two examples. The wrapper strips common URL and email strings, but free text may still contain personal information. A process-local cache holds at most 384 vectors for candidate themes and reports, keyed by content digests. Treat those vectors as customer-derived data. They are never written to disk.
- Each request considers up to 64 candidate themes. The server prioritizes rule-based suggestions, matching product areas and recent updates. Inputs are clipped before encoding. The token limits are 96 for feedback, 32 for a theme title and 80 for a title plus context. The worker processes one request at a time, caps active plus queued requests at five, and times out an active job after 20 seconds. A timeout stops that worker until restart.
- The model produces a normalized 384-dimensional vector for each passage. The ranking score combines cosine similarity to the title and to the title plus context, weighting the stronger match at 80% and the weaker at 20%. Opposite upload and download directions are skipped when explicit. Scores below 0.40 are omitted. By default the model returns up to three suggestions.
- The separate pair comparison considers each pair of distinct report IDs once. It skips short or generic messages with too little information and explicitly opposing actions such as enabling and muting alerts. It offers pairs with cosine similarity of at least 0.54. The application checks additional customer and intent criteria before proposing a group.
- The score measures similarity, with no probability calibration. The threshold favors finding plausible material for an editor. Similar language can describe opposite opinions, distinct products or different causes. Check the original evidence before linking anything. This English model can miss specialized vocabulary and other languages.

## Resource observations

On a Windows development laptop running Node 24, the optional directory occupied about 182 MB after setup, including the 23 MB model. A standalone test process used about 257 MB of resident memory. Allow additional memory for Heard Often itself and for each additional application process.

In one run with 16 fictional themes and two examples each, worker startup took 0.48 seconds. The first ranking took 0.59 seconds. Subsequent rankings against unchanged themes had a median of about 9 ms. With 64 long candidates, the first ranking took 3.75 seconds and the next took 47 ms. These observations depend on hardware, workload and cache contents.

Run `npm --prefix semantic run benchmark` to measure the local setup. This offline diagnostic takes two fictional examples per theme as references and compares the remaining reports that the automatic rules left unlinked. In one run, the 0.40 cutoff offered suggestions for 164 of 351 such reports. The first suggestion agreed with the fixture label for 153. Raising the cutoff to 0.50 reduced coverage to 64 reports, with 62 agreements. These figures describe the development fixtures only. Validate thresholds against reviewed customer feedback from your own product.

## Model and library sources

The [Sentence Transformers model card](https://huggingface.co/sentence-transformers/all-MiniLM-L6-v2) documents the English model, mean pooling and Apache-2.0 license. The [quantized ONNX model](https://huggingface.co/sentence-transformers/all-MiniLM-L6-v2/blob/main/onnx/model_quint8_avx2.onnx) and tokenizer data come from [one pinned revision](https://huggingface.co/sentence-transformers/all-MiniLM-L6-v2/tree/1110a243fdf4706b3f48f1d95db1a4f5529b4d41).

[Hugging Face Tokenizers.js](https://github.com/huggingface/tokenizers.js) uses Apache-2.0. [Microsoft ONNX Runtime](https://github.com/microsoft/onnxruntime) uses the MIT license. Heard Often uses its [single-threaded WebAssembly execution provider for Node](https://onnxruntime.ai/docs/get-started/with-javascript/web.html). The [optional lockfile](../semantic/package-lock.json) pins the runtime dependencies.
