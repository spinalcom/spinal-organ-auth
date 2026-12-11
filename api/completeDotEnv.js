const generator = require('generate-password');
const dotenv = require('dotenv');
const { setEnvValue } = require('./writeToenvFile');

dotenv.config();
function checkOrGenerate() {
    const TOKEN_SECRET = process.env.TOKEN_SECRET || generator.generate({ length: 20, numbers: true });

    setEnvValue("TOKEN_SECRET", TOKEN_SECRET);

}

checkOrGenerate();
