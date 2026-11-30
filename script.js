// Game State
const gameState = {
  playerHand: [],
  botHand: [],
  drawDeck: [],
  discardPile: [],
  currentTurn: 'player',
  basePenalty: 0,
  stackMultiplier: 1,
  activeColor: null,
  playerCalledUno: false,
  botCalledUno: false,
  gameOver: false
};

const COLORS = ['red', 'blue', 'green', 'yellow'];
const MULTIPLIER_VALUES = ['x2', 'x4', 'x6'];

// DOM Elements
const elements = {
  gameStatus: document.getElementById('game-status'),
  botHand: document.getElementById('bot-hand'),
  playerHand: document.getElementById('player-hand'),
  discardPile: document.getElementById('discard-pile'),
  botCount: document.getElementById('bot-card-count'),
  playerCount: document.getElementById('player-card-count'),
  stackIndicator: document.getElementById('stack-indicator'),
  stackCount: document.getElementById('stack-count'),
  activeColorBadge: document.getElementById('active-color-badge'),
  drawBtn: document.getElementById('draw-btn'),
  unoBtn: document.getElementById('uno-btn'),
  catchBotBtn: document.getElementById('catch-bot-btn'),
  drawDeck: document.getElementById('draw-deck'),
  winModal: document.getElementById('win-modal'),
  modalTitle: document.getElementById('modal-title'),
  modalDesc: document.getElementById('modal-desc'),
  restartBtn: document.getElementById('restart-btn')
};

// --- SOUND & VOICE ENGINE (Web Audio API + SpeechSynthesis) ---
const audioCtx = new (window.AudioContext || window.webkitAudioContext)();

function playSynthTone(freq, type = 'sine', duration = 0.15) {
  if (audioCtx.state === 'suspended') audioCtx.resume();
  const osc = audioCtx.createOscillator();
  const gain = audioCtx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, audioCtx.currentTime);
  gain.gain.setValueAtTime(0.1, audioCtx.currentTime);
  gain.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + duration);
  osc.connect(gain);
  gain.connect(audioCtx.destination);
  osc.start();
  osc.stop(audioCtx.currentTime + duration);
}

function playSound(type) {
  const fileAudio = document.getElementById(`${type}-sound`);
  if (fileAudio && fileAudio.src && fileAudio.currentTime !== undefined) {
    fileAudio.currentTime = 0;
    fileAudio.play().catch(() => playSynthFallback(type));
  } else {
    playSynthFallback(type);
  }
}

function playSynthFallback(type) {
  if (type === 'flip') playSynthTone(440, 'sine', 0.1);
  else if (type === 'stack') playSynthTone(880, 'square', 0.25);
  else if (type === 'draw') playSynthTone(330, 'triangle', 0.15);
  else if (type === 'uno') {
    playSynthTone(523, 'sawtooth', 0.15);
    setTimeout(() => playSynthTone(659, 'sawtooth', 0.25), 150);
  } else if (type === 'win') {
    [523, 659, 783, 1046].forEach((f, i) => setTimeout(() => playSynthTone(f, 'triangle', 0.3), i * 120));
  } else if (type === 'lose') {
    [400, 350, 300, 250].forEach((f, i) => setTimeout(() => playSynthTone(f, 'sawtooth', 0.3), i * 150));
  }
}

// Voice Speech Announcer
function speakText(text) {
  if ('speechSynthesis' in window) {
    window.speechSynthesis.cancel(); // Stop previous voice
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.rate = 1.1;
    utterance.pitch = 1.0;
    window.speechSynthesis.speak(utterance);
  }
}

function setStatus(message, voiceAnnouncement = null) {
  if (elements.gameStatus) {
    elements.gameStatus.textContent = message;
  }
  if (voiceAnnouncement) {
    speakText(voiceAnnouncement);
  }
}

// Penalty stack total
function getPenaltyTotal() {
  if (gameState.basePenalty <= 0) return 0;
  return gameState.basePenalty * gameState.stackMultiplier;
}

function isMultiplierCard(card) {
  return MULTIPLIER_VALUES.includes(card.value);
}

function getMultiplierNumber(card) {
  if (card.value === 'x2') return 2;
  if (card.value === 'x4') return 4;
  if (card.value === 'x6') return 6;
  return 1;
}

// Initialize Deck
function createDeck() {
  const deck = [];
  COLORS.forEach(color => {
    for (let i = 0; i <= 9; i++) {
      deck.push({ color, value: i.toString(), type: 'number' });
      if (i !== 0) deck.push({ color, value: i.toString(), type: 'number' });
    }
    deck.push({ color, value: '+2', type: 'draw' });
    deck.push({ color, value: '+2', type: 'draw' });
    deck.push({ color, value: 'Skip', type: 'action' });
    deck.push({ color, value: 'Reverse', type: 'action' });
  });

  for (let i = 0; i < 4; i++) {
    deck.push({ color: 'black', value: '+4', type: 'wild-draw' });
    deck.push({ color: 'black', value: '+1', type: 'wild-shift' });
  }

  MULTIPLIER_VALUES.forEach(mult => {
    for (let i = 0; i < 2; i++) {
      deck.push({ color: 'black', value: mult, type: 'multiplier' });
    }
  });

  for (let i = deck.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  return deck;
}

// Start Game
function initGame() {
  gameState.drawDeck = createDeck();
  gameState.playerHand = gameState.drawDeck.splice(0, 7);
  gameState.botHand = gameState.drawDeck.splice(0, 7);

  let topCard = gameState.drawDeck.pop();
  while (topCard.color === 'black' || topCard.type !== 'number') {
    gameState.drawDeck.unshift(topCard);
    topCard = gameState.drawDeck.pop();
  }

  gameState.discardPile = [topCard];
  gameState.activeColor = topCard.color;
  gameState.basePenalty = 0;
  gameState.stackMultiplier = 1;
  gameState.playerCalledUno = false;
  gameState.botCalledUno = false;
  gameState.gameOver = false;
  gameState.currentTurn = 'player';

  if (elements.winModal) elements.winModal.classList.add('hidden');
  render();
  setStatus('Game Started! Your Turn.');
}

// UNO++ Stacking Logic
function canPlayCard(card) {
  const topCard = gameState.discardPile[gameState.discardPile.length - 1];

  if (gameState.basePenalty > 0) {
    if (card.value === '+1') return true;
    if (card.value === '+4') return true;
    if (isMultiplierCard(card)) return true;

    if ((card.value === '+2' || card.value === '+4') && card.color === gameState.activeColor) {
      return true;
    }

    if (card.value === topCard.value && (card.value === '+2' || card.value === '+4')) {
      return true;
    }

    return false;
  }

  if (isMultiplierCard(card)) return false;
  if (card.color === 'black') return true;
  if (card.color === gameState.activeColor) return true;
  if (card.value === topCard.value) return true;

  return false;
}

function applyCardEffect(card, ownerHand, isBot) {
  let isStackingMove = false;

  if (card.value === '+4') {
    gameState.basePenalty += 4;
    isStackingMove = true;
  } else if (card.value === '+2') {
    gameState.basePenalty += 2;
    isStackingMove = true;
  } else if (card.value === '+1') {
    gameState.basePenalty += 1;
    isStackingMove = true;
  } else if (isMultiplierCard(card)) {
    gameState.stackMultiplier = getMultiplierNumber(card);
    isStackingMove = true;
  }

  if (card.color === 'black') {
    const fallback = isBot ? 'red' : 'blue';
    gameState.activeColor = getMostCommonColor(ownerHand) || fallback;
  } else {
    gameState.activeColor = card.color;
  }

  return isStackingMove;
}

// Player Play
function playCard(index) {
  if (gameState.currentTurn !== 'player' || gameState.gameOver) return;

  const card = gameState.playerHand[index];
  if (!canPlayCard(card)) {
    if (gameState.basePenalty > 0) {
      setStatus(`Stack active (+${getPenaltyTotal()})! Play +2/+4/+1, multiplier, or Draw.`);
    } else {
      setStatus(`Cannot play ${card.value}. Match color ${gameState.activeColor} or value.`);
    }
    return;
  }

  gameState.playerHand.splice(index, 1);
  gameState.discardPile.push(card);

  const isStackMove = applyCardEffect(card, gameState.playerHand, false);
  playSound(isStackMove ? 'stack' : 'flip');

  if (gameState.playerHand.length === 0) {
    triggerGameOver(true);
    return;
  }

  const total = getPenaltyTotal();
  if (total > 0) {
    setStatus(`Played ${card.value}! Stack is now +${total}.`, `Penalty stack ${total}`);
  } else {
    setStatus(`Played ${card.color} ${card.value}. Bot's turn...`);
  }

  gameState.currentTurn = 'bot';
  render();
  setTimeout(botTurn, 1200);
}

// Player Draw
function drawCard() {
  if (gameState.currentTurn !== 'player' || gameState.gameOver) return;

  const countToDraw = gameState.basePenalty > 0 ? getPenaltyTotal() : 1;
  for (let i = 0; i < countToDraw; i++) {
    if (gameState.drawDeck.length === 0) replenishDeck();
    if (gameState.drawDeck.length > 0) gameState.playerHand.push(gameState.drawDeck.pop());
  }

  playSound('draw');
  if (gameState.basePenalty > 0) {
    setStatus(`Drew ${countToDraw} penalty cards!`, `Drew ${countToDraw} cards`);
    gameState.basePenalty = 0;
    gameState.stackMultiplier = 1;
  } else {
    setStatus('Drew 1 card.');
  }

  gameState.currentTurn = 'bot';
  render();
  setTimeout(botTurn, 1200);
}

// Bot Turn
function botTurn() {
  if (gameState.currentTurn !== 'bot' || gameState.gameOver) return;

  if (gameState.botHand.length === 2) {
    gameState.botCalledUno = Math.random() > 0.5;
    if (gameState.botCalledUno) speakText("Bot says UNO!");
  }

  const validIndices = [];
  gameState.botHand.forEach((card, idx) => {
    if (canPlayCard(card)) validIndices.push(idx);
  });

  if (validIndices.length > 0) {
    const cardIndex = validIndices[0];
    const card = gameState.botHand.splice(cardIndex, 1)[0];
    gameState.discardPile.push(card);

    const isStackMove = applyCardEffect(card, gameState.botHand, true);
    playSound(isStackMove ? 'stack' : 'flip');

    if (gameState.botHand.length === 0) {
      triggerGameOver(false);
      return;
    }

    const total = getPenaltyTotal();
    if (total > 0) {
      setStatus(`Bot played ${card.value}! Stack is now +${total}.`, `Bot stacked ${card.value}`);
    } else {
      setStatus(`Bot played ${card.value}. Your Turn!`);
    }
  } else {
    const countToDraw = gameState.basePenalty > 0 ? getPenaltyTotal() : 1;
    for (let i = 0; i < countToDraw; i++) {
      if (gameState.drawDeck.length === 0) replenishDeck();
      if (gameState.drawDeck.length > 0) gameState.botHand.push(gameState.drawDeck.pop());
    }
    playSound('draw');
    if (gameState.basePenalty > 0) {
      setStatus(`Bot took +${countToDraw} penalty cards! Your Turn!`, `Bot drew ${countToDraw}`);
      gameState.basePenalty = 0;
      gameState.stackMultiplier = 1;
    } else {
      setStatus('Bot drew 1 card. Your Turn!');
    }
  }

  gameState.currentTurn = 'player';
  render();
}

function triggerGameOver(playerWon) {
  gameState.gameOver = true;
  render();

  if (playerWon) {
    playSound('win');
    setStatus('🎉 You WON UNO++!', 'Congratulations! You won!');
    elements.modalTitle.textContent = '🏆 Victory!';
    elements.modalDesc.textContent = 'You cleared your hand and conquered UNO++!';
  } else {
    playSound('lose');
    setStatus('🤖 Computer Bot Won!', 'Computer bot won the game.');
    elements.modalTitle.textContent = '🤖 Game Over';
    elements.modalDesc.textContent = 'The Bot cleared its hand first. Try again!';
  }

  setTimeout(() => elements.winModal.classList.remove('hidden'), 600);
}

function getMostCommonColor(hand) {
  const counts = { red: 0, blue: 0, green: 0, yellow: 0 };
  hand.forEach(c => { if (counts[c.color] !== undefined) counts[c.color]++; });
  return Object.keys(counts).reduce((a, b) => counts[a] > counts[b] ? a : b);
}

function replenishDeck() {
  if (gameState.discardPile.length <= 1) return;
  const top = gameState.discardPile.pop();
  gameState.drawDeck = gameState.discardPile.reverse();
  gameState.discardPile = [top];
}

function render() {
  if (elements.playerCount) elements.playerCount.textContent = gameState.playerHand.length;
  if (elements.botCount) elements.botCount.textContent = gameState.botHand.length;

  elements.botHand.innerHTML = '';
  gameState.botHand.forEach(() => {
    const cardEl = document.createElement('div');
    cardEl.className = 'card back-card';
    cardEl.innerHTML = '<span>UNO</span>';
    elements.botHand.appendChild(cardEl);
  });

  elements.playerHand.innerHTML = '';
  gameState.playerHand.forEach((card, index) => {
    const cardEl = document.createElement('div');
    cardEl.className = `card ${card.color}`;
    cardEl.innerHTML = `<span>${card.value}</span>`;
    cardEl.addEventListener('click', () => playCard(index));
    elements.playerHand.appendChild(cardEl);
  });

  elements.discardPile.innerHTML = '';
  if (gameState.discardPile.length > 0) {
    const topCard = gameState.discardPile[gameState.discardPile.length - 1];
    const topEl = document.createElement('div');
    topEl.className = `card ${topCard.color === 'black' ? gameState.activeColor : topCard.color}`;
    topEl.innerHTML = `<span>${topCard.value}</span>`;
    elements.discardPile.appendChild(topEl);
  }

  const total = getPenaltyTotal();
  if (total > 0) {
    elements.stackIndicator.classList.remove('hidden');
    elements.stackCount.textContent = total;
  } else {
    elements.stackIndicator.classList.add('hidden');
  }

  if (elements.activeColorBadge) {
    elements.activeColorBadge.style.backgroundColor = gameState.activeColor || '#ffffff';
  }
}

// Listeners
elements.drawBtn.addEventListener('click', drawCard);
elements.drawDeck.addEventListener('click', drawCard);
elements.unoBtn.addEventListener('click', () => {
  gameState.playerCalledUno = true;
  playSound('uno');
  setStatus('You called UNO!', 'UNO!');
});

elements.catchBotBtn.addEventListener('click', () => {
  if (gameState.botHand.length === 1 && !gameState.botCalledUno) {
    setStatus('Caught Bot! Bot draws +2.', 'Caught the bot!');
    for (let i = 0; i < 2; i++) {
      if (gameState.drawDeck.length > 0) gameState.botHand.push(gameState.drawDeck.pop());
    }
    render();
  } else {
    setStatus('Bot is safe!');
  }
});

elements.restartBtn.addEventListener('click', initGame);

// Start
initGame();
