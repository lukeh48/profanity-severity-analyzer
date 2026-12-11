// analyzer.js — the ONE place this plugin reaches into the Vulgarity Analyzer plugin.
// The Analyzer plugin is a required companion, installed next to this one:
//   wp-content/plugins/vulgarity-analyzer/   (its code and the audience rules)
//   wp-content/plugins/vulgarity-rating/     (this plugin)
// So "../../vulgarity-analyzer/js/..." from this folder is the Analyzer's own file. Reusing its
// files (instead of copying them) means the audience limits, the upload code and the link import
// are defined once: change them in the Analyzer and this plugin follows.

export { AUDIENCES, SEVERITY_ORDER, SEVERITY_LABEL, SEVERITY_COLOR } from "../../vulgarity-analyzer/js/constants.js";
export { getVerdict, countBySeverity, weightedScore } from "../../vulgarity-analyzer/js/stats.js";
export { parseJobInput, fetchJob, pollIntervalMs, JobNotFoundError, DEMO_KEY, API_BASE, IMPORT_BASE } from "../../vulgarity-analyzer/js/jobApi.js";
export { uploadVideo, checkFile, formatBytes } from "../../vulgarity-analyzer/js/upload.js";
export { importFromLink, looksLikeWebLink } from "../../vulgarity-analyzer/js/linkImport.js";
export { describeJob, jobToAnalysis } from "../../vulgarity-analyzer/js/jobAdapter.js";
