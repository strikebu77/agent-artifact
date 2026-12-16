for (const media of document.querySelectorAll('img[data-media-ref],video[data-media-ref]')) {
  media.src = document.getElementById(media.dataset.mediaRef).src;
}
