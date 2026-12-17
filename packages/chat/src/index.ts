import { settings } from './config.ts';
import { localServer } from './server.ts';

localServer(settings()).listen(4178, '127.0.0.1', () => {
  process.stdout.write('Oddsforge http://127.0.0.1:4178/\n');
});
