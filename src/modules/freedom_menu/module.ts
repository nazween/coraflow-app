import { defineModule } from '@/lib/modules';

/**
 * Freedom Menu (FM-01, wave A plan 3.6): the staff price list of the Freedom Shop, read only: search, category chips, one row per
 * article with its price. The shop is paid at the counter; nothing here orders or pays.
 *
 * `freedom_menu.menu` follows the website's `mobile_menu.freedom_menu` switch, so the launcher tile is shown or hidden from the
 * Mobile menu settings. The list is saved on the phone (`persist: true`) so it reads offline. Nothing in the portal writes it
 * (Finance loads prices outside the portal), so there is no change notice and no `onNotice`: the screen asks again when its copy
 * is older than five minutes. The website's `/freedom-menu` opens this screen (the guest version of that page stays on the web).
 */
export default defineModule({
  id: 'freedom_menu',
  title: 'Freedom Menu',
  icon: 'menu',
  group: 'everyday',
  order: 40,
  entry: '/m/freedom_menu',
  menuCap: 'freedom_menu.menu',
  keywords: ['shop', 'prices', 'food', 'drinks'],
  persist: true,
  links: [{ web: '/freedom-menu', app: () => '/m/freedom_menu' }],
});
