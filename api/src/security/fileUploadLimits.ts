import fileUpload = require("express-fileupload");

const MAX_FILE_SIZE = 2 * 1024 * 1024;

/**
 * Multipart bodies are parsed before any authentication and no route of Auth keeps a file: only
 * small forms are accepted (counter-audit N11).
 */
export function limitedFileUpload() {
	return fileUpload({ abortOnLimit: true, limits: { fileSize: MAX_FILE_SIZE, files: 1, fields: 100, fieldSize: 100 * 1024 } });
}
