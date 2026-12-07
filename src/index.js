import { createServer } from './server.js';

const port = Number(process.env.PORT) || 3000;
const testMode = process.env.TEST_MODE === '1';

createServer({ testMode }).listen(port, () => {
  console.log(`mini-shop v1 실행 중: http://localhost:${port}`);
  console.log(`테스트 지원 API(/test/*): ${testMode ? '켜짐' : '꺼짐'}`);
});
