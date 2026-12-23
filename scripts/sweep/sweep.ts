/** npm run sweep의 입구(하는 일은 run.ts) */
import { main } from './run';

main(process.argv.slice(2), process.env).then(
  (code) => process.exit(code),
  (e) => {
    console.error(e);
    process.exit(1);
  },
);
