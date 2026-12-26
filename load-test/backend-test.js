import http from 'k6/http';
import { check, sleep } from 'k6';

export const options = {
  vus: 5,
  duration: '30s',
};

export default function () {
  const response = http.get(
    'https://ai-personal-finance-backend-va71.onrender.com/health'
  );

  check(response, {
    'Backend status is 200': (r) => r.status === 200,
    'Response below 5 seconds': (r) => r.timings.duration < 5000,
  });

  sleep(2);
}