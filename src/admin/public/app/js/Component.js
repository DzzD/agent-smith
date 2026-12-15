import { CoreComponent } from '../../core/js/CoreComponent.js';

export class Component extends CoreComponent
{
  #listeners;

  get sharedData()
  {
    return App.data;
  }

  subscribe(event, callback)
  {
    this.#listeners ??= new AbortController();
    this.sharedData.addEventListener(event, callback, { signal: this.#listeners.signal });
  }

  onUnload()
  {
    this.#listeners?.abort();
    this.#listeners = undefined;
    super.onUnload();
  }
}
