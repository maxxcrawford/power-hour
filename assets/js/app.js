const ROUND_LIMIT = 60;
const STARTUP_TIMEOUT_MS = 15_000;
const INTERMISSION_TIMEOUT_MS = 6_000;
const LAST_RESORT_CLIP = { videoId: "dN8Z7y_QcwE", start: 123 };

const hash = window.location.hash.slice(1);
const roundDuration = hash === "debug-end" ? 5_000 : hash === "debug" ? 10_000 : 60_000;
const isPlayerPage = document.body.id === "player";
const staticFx = document.getElementById("staticFx");
const shotClip = document.getElementById("shotClip");
const turnOffFx = document.getElementById("turnOffFx");
const startButton = document.getElementById("startButton");
const playButton = document.getElementById("playButton");
const skipButton = document.getElementById("newVideo");
const muteButton = document.getElementById("muteButton");
const settingsPanel = document.querySelector(".settings-panel");
const status = document.getElementById("playbackStatus");
const countdown = document.getElementById("countdownSeconds");
const progressBar = document.getElementById("progressBar");
const roundCount = document.getElementById("roundCount");

let videoFrame;
let phase = "loading";
let roundClips;
let reserveClips;
let introClips;
let breakClip;
let roundIndex;
let roundClip;
let remainingTime = roundDuration;
let roundDeadline;
let roundTimer;
let intermissionTimer;
let playIntermission = true;
let playBreakClip = false;
let wakeLock;
let requestingWakeLock = false;
const unavailableClips = new Set();

function shuffle(clips) {
	for (let index = clips.length - 1; index > 0; index--) {
		const target = Math.floor(Math.random() * (index + 1));
		[clips[index], clips[target]] = [clips[target], clips[index]];
	}
}

async function fetchPlaylist(signal) {
	// Vite fingerprints this URL, so the browser cache follows the deployed playlist.
	const response = await fetch(new URL("./playlist.json", import.meta.url), { signal });
	if (!response.ok) {
		throw new Error("The playlist could not be loaded.");
	}
	const { playlist } = await response.json();
	if (!Array.isArray(playlist?.videoPlaylist) || playlist.videoPlaylist.length === 0) {
		throw new Error("The playlist is empty or invalid.");
	}
	return playlist;
}

function loadYouTubePlayer(signal) {
	return new Promise((resolve, reject) => {
		const script = document.createElement("script");
		const abort = () => {
			script.remove();
			delete window.onYouTubeIframeAPIReady;
			reject(signal.reason);
		};

		signal.addEventListener("abort", abort, { once: true });
		window.onYouTubeIframeAPIReady = () => {
			delete window.onYouTubeIframeAPIReady;
			try {
				new window.YT.Player("videoFrame", {
					height: "390",
					width: "640",
					playerVars: { controls: 0, playsinline: 1, origin: window.location.origin },
					events: {
						onReady: ({ target }) => {
							signal.removeEventListener("abort", abort);
							resolve(target);
						},
						onStateChange: onVideoStateChange,
						onError: onVideoError,
					},
				});
			} catch (error) {
				reject(error);
			}
		};
		script.src = "https://www.youtube.com/iframe_api";
		script.addEventListener("error", () => reject(new Error("YouTube could not be loaded.")), { once: true });
		document.head.append(script);
	});
}

function showStatic(visible) {
	staticFx.classList.toggle("hidden", !visible);
	if (visible) {
		staticFx.play().catch(() => {});
	} else {
		staticFx.pause();
	}
}

function updateStatus(message = "") {
	status.textContent = message;
}

function setPhase(nextPhase) {
	phase = nextPhase;
	playButton.disabled = phase !== "playing" && phase !== "paused";
	skipButton.disabled = phase !== "playing";
	const paused = phase === "paused" || phase === "finished";
	playButton.setAttribute("aria-label", paused ? "Resume" : "Pause");
	playButton.firstElementChild.classList.toggle("fa-play", paused);
	playButton.firstElementChild.classList.toggle("fa-pause", !paused);
	void syncWakeLock();
}

async function syncWakeLock() {
	if (!navigator.wakeLock) return;

	const shouldHoldLock = () => document.visibilityState === "visible"
		&& (phase === "playing" || phase === "intermission");
	if (!shouldHoldLock()) {
		const previousLock = wakeLock;
		wakeLock = undefined;
		if (previousLock && !previousLock.released) {
			await previousLock.release().catch(() => {});
		}
		return;
	}

	if ((wakeLock && !wakeLock.released) || requestingWakeLock) return;
	requestingWakeLock = true;
	try {
		const lock = await navigator.wakeLock.request("screen");
		if (shouldHoldLock()) {
			wakeLock = lock;
		} else {
			await lock.release();
		}
	} catch {
		// Wake lock can be denied by the browser or the operating system.
	} finally {
		requestingWakeLock = false;
	}
}

function playRoundClip() {
	showStatic(true);
	if (!roundClip) return;

	if (phase === "ready") {
		videoFrame.cueVideoById(roundClip.videoId, roundClip.start);
	} else {
		const elapsed = (roundDuration - remainingTime) / 1000;
		videoFrame.loadVideoById(roundClip.videoId, roundClip.start + elapsed);
	}
}

function replaceRoundClip(didFail) {
	let replacement;
	while (reserveClips.length > 0) {
		const candidate = reserveClips.shift();
		if (candidate.videoId !== roundClip?.videoId && !unavailableClips.has(candidate.videoId)) {
			replacement = candidate;
			break;
		}
	}

	if (replacement) {
		roundClip = replacement;
		if (roundTimer !== undefined) remainingTime = Math.max(0, roundDeadline - performance.now());
		updateStatus();
		playRoundClip();
	} else if (didFail) {
		roundClip = undefined;
		showStatic(true);
		updateStatus("No replacement clip is available for this round.");
	} else {
		updateStatus("No more replacement clips are available.");
	}
}

function playIntro() {
	const clip = introClips.shift();
	if (clip) {
		videoFrame.loadVideoById(clip.videoId, clip.start);
	} else {
		showStatic(true);
	}
}

function onVideoError() {
	if (!videoFrame) return;

	if (!isPlayerPage) {
		playIntro();
	} else if (phase === "ready" || phase === "playing") {
		if (roundClip) unavailableClips.add(roundClip.videoId);
		replaceRoundClip(true);
	} else if (phase === "paused") {
		showStatic(true);
	}
}

function onVideoStateChange({ data, target }) {
	if (data === window.YT.PlayerState.PLAYING) showStatic(false);

	if (
		data === window.YT.PlayerState.ENDED
		&& phase === "paused"
		&& playBreakClip
		&& target.getVideoData().video_id === breakClip?.videoId
	) {
		target.loadVideoById(breakClip.videoId, breakClip.start);
	}
}

function renderRemainingTime() {
	const seconds = Math.ceil(remainingTime / 1000);
	const minutes = Math.floor(seconds / 60);
	countdown.textContent = `-${minutes}:${String(seconds % 60).padStart(2, "0")}`;
	progressBar.style.width = `${remainingTime / roundDuration * 100}%`;
}

function startTimer() {
	roundDeadline = performance.now() + remainingTime;
	roundTimer = window.setInterval(() => {
		remainingTime = Math.max(0, roundDeadline - performance.now());
		renderRemainingTime();
		if (remainingTime === 0) finishRound();
	}, 200);
}

function prepareRound() {
	roundClip = roundClips[roundIndex];
	remainingTime = roundDuration;
	roundCount.textContent = roundIndex + 1;
	renderRemainingTime();
	updateStatus();

	if (unavailableClips.has(roundClip.videoId)) {
		replaceRoundClip(true);
	} else {
		playRoundClip();
	}
}

function advanceRound() {
	clearTimeout(intermissionTimer);
	shotClip.pause();
	shotClip.classList.add("hidden");
	roundIndex++;
	setPhase("playing");
	prepareRound();
	startTimer();
}

function finishIntermission() {
	if (phase === "intermission") advanceRound();
}

function finishRound() {
	clearInterval(roundTimer);
	roundTimer = undefined;
	videoFrame.pauseVideo();
	if (roundIndex + 1 === roundClips.length) {
		setPhase("finished");
		showStatic(false);
		turnOffFx.classList.remove("hidden");
		turnOffFx.play().catch(() => {});
		updateStatus("Session complete.");
		return;
	}

	if (!playIntermission) {
		advanceRound();
		return;
	}

	setPhase("intermission");
	showStatic(false);
	shotClip.currentTime = 0;
	shotClip.classList.remove("hidden");
	intermissionTimer = window.setTimeout(finishIntermission, INTERMISSION_TIMEOUT_MS);
	shotClip.play().catch(finishIntermission);
}

function startPlayback() {
	if (phase !== "ready") return;

	document.body.classList.add("is-loaded");
	startButton.hidden = true;
	setPhase("playing");
	if (roundClip) videoFrame.playVideo();
	startTimer();
}

function togglePlayback() {
	if (phase === "playing") {
		remainingTime = Math.max(0, roundDeadline - performance.now());
		clearInterval(roundTimer);
		roundTimer = undefined;
		setPhase("paused");
		renderRemainingTime();
		showStatic(true);
		if (playBreakClip && breakClip) {
			videoFrame.loadVideoById(breakClip.videoId, breakClip.start);
		} else {
			videoFrame.pauseVideo();
		}
	} else if (phase === "paused") {
		setPhase("playing");
		playRoundClip();
		startTimer();
	}
}

function toggleMute() {
	const muted = !videoFrame.isMuted();
	if (muted) {
		videoFrame.mute();
	} else {
		videoFrame.unMute();
	}
	muteButton.setAttribute("aria-pressed", String(muted));
	muteButton.firstElementChild.classList.toggle("fa-volume", !muted);
	muteButton.firstElementChild.classList.toggle("fa-volume-mute", muted);
	document.body.classList.toggle("is-muted", muted);
	staticFx.muted = muted;
	shotClip.muted = muted;
}

function attachControls() {
	startButton.addEventListener("click", startPlayback);
	playButton.addEventListener("click", togglePlayback);
	skipButton.addEventListener("click", () => replaceRoundClip(false));
	muteButton.addEventListener("click", toggleMute);
	document.getElementById("settingsOpenButton").addEventListener("click", () => settingsPanel.classList.add("open"));
	document.getElementById("settingsCloseButton").addEventListener("click", () => settingsPanel.classList.remove("open"));
	document.querySelectorAll(".settings-button").forEach(button => {
		button.addEventListener("click", event => {
			event.preventDefault();
			if (button.classList.contains("offline")) return;

			const enabled = button.dataset.value === "false";
			button.dataset.value = String(enabled);
			button.firstElementChild.classList.toggle("fa-toggle-off", !enabled);
			button.firstElementChild.classList.toggle("fa-toggle-on", enabled);
			if (button.dataset.setting === "shotClip") {
				playIntermission = enabled;
			} else {
				playBreakClip = enabled;
			}
		});
	});
	shotClip.addEventListener("ended", finishIntermission);
	shotClip.addEventListener("error", finishIntermission);
	document.addEventListener("visibilitychange", syncWakeLock);
	window.addEventListener("keydown", event => {
		if (event.repeat || event.target.closest("input, textarea, select, [contenteditable]")) return;

		switch (event.key) {
			case " ":
				if (event.target.closest("button, a")) return;
				event.preventDefault();
				if (phase === "ready") startPlayback();
				else togglePlayback();
				break;
			case "m":
				toggleMute();
				break;
			case "n":
				if (phase === "playing") replaceRoundClip(false);
				break;
			case "s":
				if (phase !== "ready") settingsPanel.classList.toggle("open");
				break;
		}
	});
}

function setupPlayer({ videoPlaylist, endingVideos, pauseVideos }) {
	const mainClips = [...videoPlaylist];
	if (hash === "shuffle") shuffle(mainClips);

	const endings = (endingVideos ?? []).slice(0, ROUND_LIMIT);
	const mainRoundCount = ROUND_LIMIT - endings.length;
	roundClips = [...mainClips.slice(0, mainRoundCount), ...endings];
	reserveClips = [...mainClips.slice(mainRoundCount), LAST_RESORT_CLIP];
	breakClip = pauseVideos?.[0];
	const requestedRound = hash === "debug-end" ? roundClips.length : Number(hash);
	roundIndex = Number.isInteger(requestedRound) && requestedRound > 0 && requestedRound <= roundClips.length
		? requestedRound - 1
		: 0;

	videoFrame.setVolume(100);
	document.getElementById("roundTotal").textContent = roundClips.length;
	attachControls();
	setPhase("ready");
	prepareRound();
	startButton.hidden = false;
}

async function initialize() {
	const controller = new AbortController();
	const timeout = setTimeout(() => controller.abort(), STARTUP_TIMEOUT_MS);
	try {
		const [playlist, player] = await Promise.all([
			fetchPlaylist(controller.signal),
			loadYouTubePlayer(controller.signal),
		]);
		videoFrame = player;
		if (isPlayerPage) {
			setupPlayer(playlist);
		} else {
			introClips = [...(playlist.introVideos ?? [])];
			document.body.classList.add("is-loaded");
			videoFrame.mute();
			playIntro();
		}
	} catch (error) {
		controller.abort();
		if (isPlayerPage) {
			updateStatus("Playback could not load. Check your connection and try again.");
			document.getElementById("retryPlayback").hidden = false;
		} else {
			document.body.classList.add("is-loaded");
			showStatic(true);
		}
		console.error(error);
	} finally {
		clearTimeout(timeout);
		document.body.classList.remove("is-loading");
	}
}

document.getElementById("retryPlayback")?.addEventListener("click", () => window.location.reload());
void initialize();
