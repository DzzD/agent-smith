import { CoreLoader } from '../../core/js/CoreLoader.js';

export class Loader extends CoreLoader
{
  static setVersion()
  {
    super.setVersion(crypto.getRandomValues(new Uint32Array(1))[0]);
  }
}
