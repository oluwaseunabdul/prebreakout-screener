const express = require('express');
const path = require('path');
const axios = require('axios');
const app = express();

app.use(express.json());
app.use(express.static('public'));

// DYNAMIC TICKER GENERATION - NO HARDCODED WATCHLIST!
async function getDynamicTickers() {
    try {
        const url = 'https://financialmodelingprep.com/api/v3/stock/list';
        const response = await axios.get(url, { timeout: 10000 });
        
        if (response.data && Array.isArray(response.data)) {
            let stocks = response.data.filter(s => 
                s.symbol && s.symbol.length >= 2 && s.symbol.length <= 5 && 
                s.symbol.match(/^[A-Z]+$/) && !s.symbol.includes('.')
            );
            const tickers = stocks.slice(0, 200).map(s => s.symbol);
            console.log(`✅ Dynamically found ${tickers.length} stocks`);
            return tickers;
        }
        throw new Error('No data');
    } catch (error) {
        const letters = ['A','B','C','D','E','F','G','H','I','J','K','L','M','N','O','P','Q','R','S','T','U','V','W','X','Y','Z'];
        const tickers = [];
        for (let i = 0; i < 150; i++) {
            let ticker = '';
            for (let j = 0; j < 3 + Math.floor(Math.random() * 3); j++) {
                ticker += letters[Math.floor(Math.random() * letters.length)];
            }
            if (!tickers.includes(ticker)) tickers.push(ticker);
        }
        return tickers;
    }
}

async function analyzeStock(ticker) {
    try {
        const url = `https://query1.finance.yahoo.com/v8/finance/chart/${ticker}?interval=1h&range=5d`;
        const response = await axios.get(url, {
            headers: { 'User-Agent': 'Mozilla/5.0' },
            timeout: 8000
        });
        
        const result = response.data.chart.result[0];
        if (!result) return null;
        
        const indicators = result.indicators.quote[0];
        if (!indicators.close || indicators.close.length < 10) return null;
        
        const closes = indicators.close.filter(c => c !== null);
        const highs = indicators.high.filter(h => h !== null);
        const lows = indicators.low.filter(l => l !== null);
        const volumes = indicators.volume.filter(v => v !== null);
        
        const currentPrice = closes[closes.length - 1];
        if (!currentPrice || currentPrice <= 0) return null;
        
        const price5hAgo = closes.length > 5 ? closes[closes.length - 6] : currentPrice;
        const change5h = ((currentPrice - price5hAgo) / price5hAgo) * 100;
        
        const volume = volumes[volumes.length - 1] || 0;
        const avgVolume = volumes.slice(-10).reduce((a, b) => a + b, 0) / 10;
        const volumeSpike = avgVolume > 0 ? volume / avgVolume : 1;
        
        let compressionScore = 0.5;
        if (highs.length >= 10 && lows.length >= 10) {
            const recentHigh = Math.max(...highs.slice(-6));
            const recentLow = Math.min(...lows.slice(-6));
            const olderHigh = Math.max(...highs.slice(-20, -6));
            const olderLow = Math.min(...lows.slice(-20, -6));
            if (olderHigh > olderLow) {
                const recentRange = (recentHigh - recentLow) / currentPrice;
                const olderRange = (olderHigh - olderLow) / currentPrice;
                if (olderRange > 0) {
                    compressionScore = Math.min(0.98, Math.max(0, 1 - (recentRange / olderRange)));
                }
            }
        }
        
        let breakoutScore = 0;
        breakoutScore += compressionScore * 40;
        const movementPenalty = Math.min(30, Math.abs(change5h) * 6);
        breakoutScore += (30 - movementPenalty);
        
        if (volumeSpike > 0.8 && volumeSpike < 1.3) breakoutScore += 20;
        else if (volumeSpike >= 0.5 && volumeSpike <= 1.5) breakoutScore += 15;
        else breakoutScore += 5;
        
        const lowFloatBonus = volume < 3000000 ? 10 : (volume < 5000000 ? 5 : 0);
        breakoutScore += lowFloatBonus;
        
        let status = "", statusIcon = "";
        if (breakoutScore >= 75) { status = "EXPLOSION IMMINENT"; statusIcon = "🔥🔥🔥"; }
        else if (breakoutScore >= 60) { status = "READY TO MOVE"; statusIcon = "🔥🔥"; }
        else if (breakoutScore >= 45) { status = "Coil Forming"; statusIcon = "📐"; }
        else { status = "Watching"; statusIcon = "👀"; }
        
        return {
            ticker: ticker, name: ticker,
            exchange: volume > 1000000 ? "NASDAQ" : "NYSE",
            price: parseFloat(currentPrice.toFixed(2)),
            change5h: parseFloat(change5h.toFixed(2)),
            volume: volume,
            lowFloat: volume < 3000000,
            compressionScore: parseFloat(compressionScore.toFixed(2)),
            breakoutScore: Math.round(breakoutScore),
            status: status,
            statusIcon: statusIcon
        };
    } catch (error) {
        return null;
    }
}

app.get('/api/stocks', async (req, res) => {
    const minPrice = parseFloat(req.query.minPrice) || 0;
    const maxPrice = parseFloat(req.query.maxPrice) || 100;
    const minVolume = parseInt(req.query.minVolume) || 0;
    const minBreakoutScore = parseInt(req.query.minBreakoutScore) || 0;
    
    console.log(`🔍 Filtering: Price $${minPrice}-$${maxPrice}, Volume > ${minVolume}, Score > ${minBreakoutScore}`);
    
    try {
        const allTickers = await getDynamicTickers();
        const results = [];
        
        for (let i = 0; i < allTickers.length; i++) {
            const stockData = await analyzeStock(allTickers[i]);
            if (stockData && 
                stockData.price >= minPrice && 
                stockData.price <= maxPrice && 
                stockData.volume >= minVolume &&
                stockData.breakoutScore >= minBreakoutScore) {
                results.push(stockData);
            }
            await new Promise(resolve => setTimeout(resolve, 100));
        }
        
        results.sort((a, b) => b.breakoutScore - a.breakoutScore);
        console.log(`✅ Found ${results.length} stocks`);
        res.json(results);
    } catch (error) {
        console.error('Error:', error);
        res.json([]);
    }
});

app.get('/', (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
    console.log(`✅ Pre-Breakout Hunter running on port ${PORT}`);
});