/*
 * Copyright 2022 SpinalCom - www.spinalcom.com
 *
 * This file is part of SpinalCore.
 *
 * Please read all of the following terms and conditions
 * of the Free Software license Agreement ("Agreement")
 * carefully.
 *
 * This Agreement is a legally binding contract between
 * the Licensee (as defined below) and SpinalCom that
 * sets forth the terms and conditions that govern your
 * use of the Program. By installing and/or using the
 * Program, you agree to abide by all the terms and
 * conditions stated or referenced herein.
 *
 * If you do not agree to abide by these terms and
 * conditions, do not demonstrate your acceptance and do
 * not install or use the Program.
 * You should have received a copy of the license along
 * with this file. If not, see
 * <http://resources.spinalcom.com/licenses.pdf>.
 */
const fs = require('fs');
const path = require('path');
const dotenv = require('dotenv');

const envFilePath = path.resolve(__dirname, '.env');

const ensureEnvFileExists = (filePath = envFilePath) => {
  if (!fs.existsSync(filePath)) {
    fs.writeFileSync(filePath, `
# Hub info
ORGAN_NAME=""
SPINAL_USER_ID=''
SPINALHUB_IP=''
SPINAL_PASSWORD=''
SPINALHUB_PORT=''

# Auth info
TOKEN_SECRET=""
MAX_LOGIN_ATTEMPTS="5"
ACCOUNT_LOCK_DURATION_MINUTES="15"
TOKEN_BOS_ADMIN=""

# Server info
REQUESTS_PORT=''
LIMIT_LOG="3000"
SERVER_PROTOCOL="http" # https / http
SSL_CERT_PATH=""
SSL_KEY_PATH=""
NODE_TLS_REJECT_UNAUTHORIZED=0

# Cookie authentication (leave blank to infer Secure from SERVER_PROTOCOL)
AUTH_COOKIE_NAME="auth_token"
AUTH_COOKIE_SECURE=""
AUTH_COOKIE_DOMAIN=""
AUTH_COOKIE_SAME_SITE="lax"
      `);
  }
};

// read .env file & convert to array
const readEnvVars = (filePath = envFilePath) => {
  ensureEnvFileExists(filePath);
  const content = fs.readFileSync(filePath, 'utf-8');
  return content ? content.split(/\r?\n/) : [];
};

function getEnvValue(key) {
  // find the line that contains the key (exact match)
  const matchedLine = readEnvVars().find((line) => line.split('=')[0] === key);
  // split the line (delimiter is '=') and return the item at index 2
  return matchedLine !== undefined ? matchedLine.split('=')[1] : null;
}

function formatEnvValue(key, value) {
  const candidates = [value, `"${value}"`, `'${value}'`, `\`${value}\``];
  for (const candidate of candidates) {
    if (dotenv.parse(`${key}=${candidate}`)[key] === value) return candidate;
  }
  throw new Error(`Unable to safely store ${key} in .env.`);
}

function setEnvValue(key, value, filePath = envFilePath) {
  const stringValue = String(value);
  const formattedValue = formatEnvValue(key, stringValue);
  ensureEnvFileExists(filePath);

  const content = fs.readFileSync(filePath, 'utf-8');
  const envVars = content ? content.split(/\r?\n/) : [];
  const escapedKey = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const targetPattern = new RegExp(`^\\s*(?:export\\s+)?${escapedKey}\\s*=`);
  const targetIndexes = [];

  envVars.forEach((line, index) => {
    if (targetPattern.test(line)) targetIndexes.push(index);
  });

  if (targetIndexes.length === 0) {
    envVars.push(`${key}=${formattedValue}`);
  } else {
    for (const index of targetIndexes) envVars[index] = `${key}=${formattedValue}`;
  }

  const newline = content.includes('\r\n') ? '\r\n' : '\n';
  fs.writeFileSync(filePath, envVars.join(newline), { mode: 0o600 });
  // the mode above only applies to a new file
  fs.chmodSync(filePath, 0o600);
}

// examples
// setEnvValue('KEY_1', 'value 1');
module.exports = { getEnvValue, setEnvValue };
