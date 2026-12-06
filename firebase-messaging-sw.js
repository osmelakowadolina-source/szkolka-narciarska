/* Firebase displays notification messages automatically in the background. */
importScripts(
  'https://www.gstatic.com/firebasejs/12.18.0/firebase-app-compat.js',
  'https://www.gstatic.com/firebasejs/12.18.0/firebase-messaging-compat.js'
);
firebase.initializeApp({
  apiKey: 'AIzaSyBLd4jinbw7dbxocfoawqNMh1gGQgNEAkU',
  authDomain: 'szkolka-7b3d5.firebaseapp.com',
  projectId: 'szkolka-7b3d5',
  storageBucket: 'szkolka-7b3d5.firebasestorage.app',
  messagingSenderId: '843176275247',
  appId: '1:843176275247:web:5a44f9d096ebaad44205da'
});
firebase.messaging();
