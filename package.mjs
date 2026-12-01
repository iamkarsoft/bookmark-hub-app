import { packager } from '@electron/packager'
const [dir] = await packager({
  dir: '.', name: 'Bookmark Hub', out: 'dist', overwrite: true, platform: 'darwin', arch: process.arch, icon: 'assets/icon.icns', asar: true, prune: false,
  appBundleId: 'local.bookmarkhub.app', appCategoryType: 'public.app-category.productivity',
  protocols: [{ name: 'Bookmark Hub link', schemes: ['bookmarkhub'] }],
  // Everything is bundled into out/, so node_modules stays behind.
  ignore: (p) => !!p && !/^\/(out(\/|$)|package\.json$)/.test(p) || /\.map$|\.test\./.test(p),
  osxSign: { identity: '-', identityValidation: false, optionsForFile: () => ({ hardenedRuntime: false }) },
})
console.log(dir)
