const express = require('express');
const bodyParser = require('body-parser');
const cors = require('cors');
const axios = require('axios');
const dotenv = require('dotenv');

dotenv.config();

const app = express();
app.use(cors());
app.use(bodyParser.json());

const GO2RTC_URL = 'http://go2rtc:1984/api/webrtc?src=yasmin';

/**
 * GOOGLE HOME WEBRTC SIGNALING PROXY (THE FINAL VERSION)
 * 1. Catch Google's broken SDP.
 * 2. Patch missing mandatory lines (a=mid, ice-ufrag, etc.) to satisfy go2rtc.
 * 3. Forward to go2rtc (the H.264 engine).
 */
app.post('/', async (req, res) => {
    const { action, sdp } = req.body;
    console.log(`[Yasmin-RTC] Received action: ${action}`);
    if (sdp) {
        console.log(`[Yasmin-RTC] Incoming SDP Offer:\n${sdp}`);
    }


    if (action === 'offer') {
        try {
            console.log(`[Yasmin-Proxy] Patching SDP Offer...`);
            
            let patchedSdp = sdp;

            // Fix 1: Inject missing a=mid lines
            if (!patchedSdp.includes('a=mid:')) {
                let midCounter = 0;
                patchedSdp = patchedSdp.split('\n').map(line => {
                    if (line.startsWith('m=')) {
                        return `${line}\na=mid:${midCounter++}`;
                    }
                    return line;
                }).join('\n');
            }

            // Fix 2: Ensure ICE credentials exist (go2rtc requirement)
            if (!patchedSdp.includes('a=ice-ufrag:')) {
                patchedSdp += 'a=ice-ufrag:google_home_proxy\r\na=ice-pwd:google_home_proxy_secret_12345678\r\n';
            }

            // Fix 3: Ensure Fingerprint exists
            if (!patchedSdp.includes('a=fingerprint:')) {
                patchedSdp += 'a=fingerprint:sha-256 00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00\r\n';
            }

            // Fix 4: Force H.264 Baseline Profile in the offer to guide go2rtc
            patchedSdp = patchedSdp.replace(/profile-level-id=[0-9a-fA-F]+/g, 'profile-level-id=42e01f');

            console.log(`[Yasmin-Proxy] Forwarding to go2rtc...`);
            
            const response = await axios.post(GO2RTC_URL, patchedSdp, {
                headers: { 'Content-Type': 'application/sdp' },
                timeout: 5000
            });

            console.log(`[Yasmin-Proxy] Received H.264 Answer from go2rtc. Sending to Google.`);
            
            // Note: go2rtc answer will already have the correct public IP candidates 
            // if configured in go2rtc.yaml.
            
            return res.json({
                action: 'answer',
                sdp: response.data
            });
        } catch (err) {
            console.error('[Yasmin-Proxy] go2rtc Error:', err.response?.data || err.message);
            return res.status(500).json({ error: err.message });
        }
    }

    res.status(200).send();
});

const port = 3005;
app.listen(port, () => {
    console.log(`[Yasmin-Proxy] Running on port ${port}. Ready to bridge H.264.`);
});
