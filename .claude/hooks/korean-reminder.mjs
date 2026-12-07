// 한국어 작성 규칙을 컨텍스트로 넣는 훅. 이벤트 이름은 stdin의 hook_event_name을 그대로 돌려준다.
// - UserPromptSubmit: 사용자가 메시지를 보낼 때마다
// - PostToolBatch: 도구 묶음이 끝나고 다음 모델 호출 전에 (긴 도구 실행 중 영어로 바뀌는 것을 막기 위해)
// 이전 실습(ai-qa-minigame)의 같은 이름 훅을 그대로 가져왔다.
// 동작 확인용: 환경 변수 KOREAN_HOOK_LOG에 파일 경로를 주면 실행할 때마다 시각과 이벤트 이름을 한 줄씩 덧붙인다.
import { appendFileSync, readFileSync } from 'node:fs';

const text = '모든 답변, 진행 안내, 기록 파일은 한국어로 작성한다. 코드·명령어·에러 코드·파일 이름은 그대로 둔다.';

let eventName = 'UserPromptSubmit';
try {
  const input = JSON.parse(readFileSync(0, 'utf8') || '{}');
  if (typeof input.hook_event_name === 'string' && input.hook_event_name) eventName = input.hook_event_name;
} catch {
  // stdin이 없거나 JSON이 아니면 기본값(UserPromptSubmit)을 쓴다
}

if (process.env.KOREAN_HOOK_LOG) {
  try {
    appendFileSync(process.env.KOREAN_HOOK_LOG, `${new Date().toISOString()} ${eventName}\n`);
  } catch {
    // 로그 실패는 훅 동작에 영향을 주지 않는다
  }
}

process.stdout.write(JSON.stringify({
  hookSpecificOutput: { hookEventName: eventName, additionalContext: text },
}));
