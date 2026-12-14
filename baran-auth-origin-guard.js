/* Move legacy GitHub Pages visitors to production before the Supabase SDK initializes.
   This keeps PKCE verifiers and OAuth state on the same origin as authentication callbacks. */
(function redirectLegacyBaranOrigin(){
  if(location.hostname!=="eyadooon-cmyk.github.io")return;
  if(location.pathname!=="/Baran-Game"&&!location.pathname.startsWith("/Baran-Game/"))return;
  const canonicalPath=location.pathname.slice("/Baran-Game".length)||"/";
  location.replace("https://baran-game.pages.dev"+canonicalPath+location.search+location.hash);
})();
