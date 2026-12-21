const path = require("path");
const { spawn } = require("child_process");

const workerPath = path.join(__dirname, "worker.py");

const recognize = (inputPath, outputDirectory) => new Promise((resolve, reject) => {
  const command = process.env.OCR_PYTHON_COMMAND?.trim() || "python";
  const child = spawn(command, [workerPath, inputPath, outputDirectory], {
    windowsHide: true,
    env: { ...process.env, PYTHONUTF8: "1", PYTHONUNBUFFERED: "1" },
    stdio: ["ignore", "pipe", "pipe"]
  });
  const stdout = [];
  let stdoutBytes = 0;
  let stderr = "";
  let timedOut = false;
  let outputTooLarge = false;
  const timeout = setTimeout(() => {
    timedOut = true;
    child.kill();
  }, 30 * 60 * 1000);

  child.stdout.on("data", (chunk) => {
    stdoutBytes += chunk.length;
    if (stdoutBytes > 6 * 1024 * 1024) {
      outputTooLarge = true;
      child.kill();
      return;
    }
    stdout.push(chunk);
  });
  child.stderr.on("data", (chunk) => {
    stderr = (stderr + chunk.toString("utf8")).slice(-12000);
  });
  child.on("error", (error) => {
    clearTimeout(timeout);
    if (error.code === "ENOENT") {
      reject(new Error("Local OCR runtime not found. Configure OCR_PYTHON_COMMAND and install server/requirements-ocr.txt."));
      return;
    }
    reject(error);
  });
  child.on("close", (code) => {
    clearTimeout(timeout);
    if (timedOut) {
      reject(new Error("Local OCR exceeded its 30-minute processing limit."));
      return;
    }
    if (outputTooLarge) {
      reject(new Error("Local OCR output exceeded the 6 MB safety limit."));
      return;
    }
    if (code !== 0) {
      reject(new Error(stderr.trim() || `Local OCR worker exited with code ${code}.`));
      return;
    }
    const resultLine = Buffer.concat(stdout).toString("utf8").split(/\r?\n/).reverse()
      .find((line) => line.startsWith("OCR_RESULT:"));
    if (!resultLine) {
      reject(new Error("Local OCR worker returned no result."));
      return;
    }
    try {
      resolve(JSON.parse(resultLine.slice("OCR_RESULT:".length)));
    } catch (error) {
      reject(new Error(`Local OCR returned invalid JSON: ${error.message}`));
    }
  });
});

module.exports = { id: "pix2text-local", recognize };
