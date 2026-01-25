// Photo Facts App - Main JavaScript

class PhotoFactsApp {
    constructor() {
        // DOM Elements
        this.apiKeySection = document.getElementById('api-key-section');
        this.apiKeyInput = document.getElementById('api-key-input');
        this.saveKeyBtn = document.getElementById('save-key-btn');

        this.cameraSection = document.getElementById('camera-section');
        this.video = document.getElementById('video');
        this.canvas = document.getElementById('canvas');
        this.capturedImage = document.getElementById('captured-image');
        this.captureBtn = document.getElementById('capture-btn');
        this.retakeBtn = document.getElementById('retake-btn');
        this.analyzeBtn = document.getElementById('analyze-btn');
        this.switchCameraContainer = document.getElementById('switch-camera-container');
        this.switchCameraBtn = document.getElementById('switch-camera-btn');

        this.resultsSection = document.getElementById('results-section');
        this.objectName = document.getElementById('object-name');
        this.factsContainer = document.getElementById('facts-container');
        this.newPhotoBtn = document.getElementById('new-photo-btn');

        this.loadingSection = document.getElementById('loading-section');
        this.errorSection = document.getElementById('error-section');
        this.errorMessage = document.getElementById('error-message');
        this.tryAgainBtn = document.getElementById('try-again-btn');

        // State
        this.stream = null;
        this.currentFacingMode = 'environment'; // Start with back camera
        this.hasMultipleCameras = false;
        this.capturedImageData = null;
        this.apiKey = null;

        this.init();
    }

    init() {
        // Check for saved API key
        this.apiKey = localStorage.getItem('anthropic_api_key');
        if (this.apiKey) {
            this.showCameraSection();
        }

        // Bind event listeners
        this.saveKeyBtn.addEventListener('click', () => this.saveApiKey());
        this.apiKeyInput.addEventListener('keypress', (e) => {
            if (e.key === 'Enter') this.saveApiKey();
        });

        this.captureBtn.addEventListener('click', () => this.capturePhoto());
        this.retakeBtn.addEventListener('click', () => this.retakePhoto());
        this.analyzeBtn.addEventListener('click', () => this.analyzePhoto());
        this.switchCameraBtn.addEventListener('click', () => this.switchCamera());
        this.newPhotoBtn.addEventListener('click', () => this.startNewPhoto());
        this.tryAgainBtn.addEventListener('click', () => this.startNewPhoto());

        // Check for multiple cameras
        this.checkForMultipleCameras();
    }

    saveApiKey() {
        const key = this.apiKeyInput.value.trim();
        if (!key) {
            alert('Please enter a valid API key');
            return;
        }

        localStorage.setItem('anthropic_api_key', key);
        this.apiKey = key;
        this.showCameraSection();
    }

    async showCameraSection() {
        this.hideAllSections();
        this.cameraSection.classList.remove('hidden');
        await this.startCamera();
    }

    async checkForMultipleCameras() {
        try {
            const devices = await navigator.mediaDevices.enumerateDevices();
            const videoDevices = devices.filter(device => device.kind === 'videoinput');
            this.hasMultipleCameras = videoDevices.length > 1;
        } catch (err) {
            console.log('Could not enumerate devices:', err);
        }
    }

    async startCamera() {
        try {
            // Stop any existing stream
            if (this.stream) {
                this.stream.getTracks().forEach(track => track.stop());
            }

            const constraints = {
                video: {
                    facingMode: this.currentFacingMode,
                    width: { ideal: 1280 },
                    height: { ideal: 720 }
                }
            };

            this.stream = await navigator.mediaDevices.getUserMedia(constraints);
            this.video.srcObject = this.stream;

            // Show video, hide captured image
            this.video.classList.remove('hidden');
            this.capturedImage.classList.add('hidden');

            // Show capture button, hide others
            this.captureBtn.classList.remove('hidden');
            this.retakeBtn.classList.add('hidden');
            this.analyzeBtn.classList.add('hidden');

            // Show switch camera button if multiple cameras
            if (this.hasMultipleCameras) {
                this.switchCameraContainer.classList.remove('hidden');
            }

        } catch (err) {
            console.error('Camera error:', err);
            this.showError('Could not access camera. Please make sure you have granted camera permissions.');
        }
    }

    async switchCamera() {
        this.currentFacingMode = this.currentFacingMode === 'environment' ? 'user' : 'environment';
        await this.startCamera();
    }

    capturePhoto() {
        // Set canvas size to match video
        this.canvas.width = this.video.videoWidth;
        this.canvas.height = this.video.videoHeight;

        // Draw video frame to canvas
        const ctx = this.canvas.getContext('2d');
        ctx.drawImage(this.video, 0, 0);

        // Get image data
        this.capturedImageData = this.canvas.toDataURL('image/jpeg', 0.8);

        // Show captured image
        this.capturedImage.src = this.capturedImageData;
        this.capturedImage.classList.remove('hidden');
        this.video.classList.add('hidden');

        // Update buttons
        this.captureBtn.classList.add('hidden');
        this.retakeBtn.classList.remove('hidden');
        this.analyzeBtn.classList.remove('hidden');
        this.switchCameraContainer.classList.add('hidden');

        // Stop camera to save resources
        if (this.stream) {
            this.stream.getTracks().forEach(track => track.stop());
        }
    }

    async retakePhoto() {
        this.capturedImageData = null;
        await this.startCamera();
    }

    async analyzePhoto() {
        if (!this.capturedImageData) {
            this.showError('No photo captured. Please take a photo first.');
            return;
        }

        this.showLoading();

        try {
            const facts = await this.callClaudeAPI(this.capturedImageData);
            this.showResults(facts);
        } catch (err) {
            console.error('Analysis error:', err);
            this.showError(err.message || 'Failed to analyze the photo. Please try again.');
        }
    }

    async callClaudeAPI(imageData) {
        // Remove the data URL prefix to get just the base64 data
        const base64Image = imageData.replace(/^data:image\/\w+;base64,/, '');

        const response = await fetch('https://api.anthropic.com/v1/messages', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'x-api-key': this.apiKey,
                'anthropic-version': '2023-06-01',
                'anthropic-dangerous-direct-browser-access': 'true'
            },
            body: JSON.stringify({
                model: 'claude-sonnet-4-20250514',
                max_tokens: 1024,
                messages: [
                    {
                        role: 'user',
                        content: [
                            {
                                type: 'image',
                                source: {
                                    type: 'base64',
                                    media_type: 'image/jpeg',
                                    data: base64Image
                                }
                            },
                            {
                                type: 'text',
                                text: `Look at this image and identify the main subject or object. Then provide exactly 3 fun, surprising, and educational scientific facts about it.

Format your response EXACTLY like this (use this exact JSON structure):
{
    "object": "Name of the object/subject identified",
    "facts": [
        "First amazing scientific fact",
        "Second amazing scientific fact",
        "Third amazing scientific fact"
    ]
}

Make the facts:
- Surprising and "wow-worthy" - things most people don't know
- Scientifically accurate and educational
- Fun and engaging to read
- Varied - cover different aspects (biology, physics, history, etc. as relevant)

Only respond with the JSON, no additional text.`
                            }
                        ]
                    }
                ]
            })
        });

        if (!response.ok) {
            const errorData = await response.json().catch(() => ({}));
            if (response.status === 401) {
                localStorage.removeItem('anthropic_api_key');
                throw new Error('Invalid API key. Please refresh and enter a valid key.');
            }
            throw new Error(errorData.error?.message || `API error: ${response.status}`);
        }

        const data = await response.json();
        const content = data.content[0].text;

        // Parse the JSON response
        try {
            // Try to extract JSON from the response (in case there's extra text)
            const jsonMatch = content.match(/\{[\s\S]*\}/);
            if (jsonMatch) {
                return JSON.parse(jsonMatch[0]);
            }
            return JSON.parse(content);
        } catch (parseErr) {
            console.error('Parse error:', parseErr, 'Content:', content);
            throw new Error('Could not parse the response. Please try again.');
        }
    }

    showResults(data) {
        this.hideAllSections();
        this.resultsSection.classList.remove('hidden');

        // Set object name
        this.objectName.textContent = `🎯 ${data.object}`;

        // Clear and populate facts
        this.factsContainer.innerHTML = '';
        data.facts.forEach((fact, index) => {
            const factCard = document.createElement('div');
            factCard.className = 'fact-card';
            factCard.innerHTML = `
                <span class="fact-number">${index + 1}</span>
                <span class="fact-text">${fact}</span>
            `;
            this.factsContainer.appendChild(factCard);
        });
    }

    async startNewPhoto() {
        this.capturedImageData = null;
        await this.showCameraSection();
    }

    showLoading() {
        this.hideAllSections();
        this.loadingSection.classList.remove('hidden');
    }

    showError(message) {
        this.hideAllSections();
        this.errorSection.classList.remove('hidden');
        this.errorMessage.textContent = message;
    }

    hideAllSections() {
        this.apiKeySection.classList.add('hidden');
        this.cameraSection.classList.add('hidden');
        this.resultsSection.classList.add('hidden');
        this.loadingSection.classList.add('hidden');
        this.errorSection.classList.add('hidden');
    }
}

// Initialize the app when DOM is loaded
document.addEventListener('DOMContentLoaded', () => {
    new PhotoFactsApp();
});
