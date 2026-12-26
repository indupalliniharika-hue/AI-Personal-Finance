import http from 'k6/http';
import { check, sleep } from 'k6';

export const options = {
  vus: 5,
  duration: '30s',
};

const BASE_URL = 'https://ai-personal-finance-gray.vercel.app';

export default function () {
  const response = http.get(BASE_URL);

  check(response, {
    'status is 200': (r) => r.status === 200,
    'response time below 5 seconds': (r) => r.timings.duration < 5000,
  });

  sleep(2);
}