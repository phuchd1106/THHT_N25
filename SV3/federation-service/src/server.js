const { getConfig } = require('./config');
const { createApp } = require('./app');

const config = getConfig();
const app = createApp();

app.listen(config.port, () => {
  console.log(`[federation-service] Running on http://localhost:${config.port}`);
});
