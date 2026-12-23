try {
  var scheme = localStorage.getItem('br-color-scheme');
  if (scheme === 'light' || scheme === 'dark') {
    var meta = document.querySelector('meta[name="color-scheme"]');
    if (meta) meta.content = scheme;
  }
  var readingTheme = localStorage.getItem('br-reading-theme');
  if (readingTheme) {
    document.documentElement.dataset.readingTheme = readingTheme;
  }
} catch (e) {}
