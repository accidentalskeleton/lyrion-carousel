import { createDemoMode } from './demo-mode.js?v=1';
import { rpc, CometDClient, resetRpcSession } from './lms.js?v=source-sync-1';
import { buildAlbumPositionIndex, locateAlbum as locateIndexedAlbum } from './catalogue.js?v=display-choice-1';
import { clamp, modulo, circularDelta, nearestPositionForIndex as nearestPosition } from './browser.js?v=display-choice-1';
import { createLmsProvider } from './providers/lms-provider.js?v=multidisc-1';
import { createSpotifyProvider } from './providers/spotify-provider.js?v=stable-spotify-album-1';
import { spotifyAlbumInformation, spotifyAlbumUrl, spotifyAlbumSearchUrl } from './spotify.js?v=stable-spotify-album-1';
import { createFastNavigator, acceleratedFlick, acceleratedWheel, createSwipeNavigationDetector, shouldRevealForWheel } from './fast-navigation.js?v=finite-scrub-1';

const root=document.getElementById('book-fan-browser'),sourceButtons=[...document.querySelectorAll('.bf-source-button')],stage=root.querySelector('.bf-stage'),meta=root.querySelector('.bf-meta'),play=root.querySelector('.bf-play'),previousTrack=root.querySelector('.bf-previous'),nextTrack=root.querySelector('.bf-next'),queueOpen=root.querySelector('.bf-queue-open'),randomPlay=root.querySelector('.bf-random'),discoveryMenu=root.querySelector('.bf-discovery-menu'),orderToggle=root.querySelector('.bf-order-toggle'),orderMenu=root.querySelector('.bf-order-menu'),frontPreview=root.querySelector('.bf-front-preview'),frontArt=root.querySelector('.bf-front-art'),frontPlay=root.querySelector('.bf-front-play'),connectionLabel=root.querySelector('.bf-connection-label'),playerSelect=root.querySelector('.bf-player-select'),powerButton=root.querySelector('.bf-player-power'),searchOpen=root.querySelector('.bf-search-open'),searchOverlay=root.querySelector('.bf-search-overlay'),searchClose=root.querySelector('.bf-search-close'),searchInput=root.querySelector('.bf-search-input'),searchStatus=root.querySelector('.bf-search-status'),searchResults=root.querySelector('.bf-search-results'),alphabet=root.querySelector('.bf-alphabet');
// This identifier lives inside the JavaScript actually loaded by this browser.
// Packaging replaces the marker; source-checkout browsers say development.
const CAROUSEL_BROWSER_BUILD='__CAROUSEL_BROWSER_BUILD_VERSION__';
root.dataset.browserBuild=CAROUSEL_BROWSER_BUILD.startsWith('__CAROUSEL_')?'development':CAROUSEL_BROWSER_BUILD;
const CAROUSEL_BROWSER_COMMIT='__CAROUSEL_BROWSER_BUILD_COMMIT__';
root.dataset.browserCommit=/^[0-9a-f]{40}$/.test(CAROUSEL_BROWSER_COMMIT)?CAROUSEL_BROWSER_COMMIT:'';
stage.classList.add('bf-shelf-active');
let connectionGeneration=0,appStarted=false,artworkNamespace='',catalogueSource='library',libraryRefreshPending=false,libraryRefreshing=false,genreRefreshPending=false,disabledGenres=new Set();
// The prepared catalogue may be older than the live LMS album count. Keep its
// unfiltered count and creation time separate for scan-revision checks.
let preparedCatalogueCount=null,preparedCatalogueCreated=null,preparedCatalogueRevision=null;
// Observe revisions per viewer; a newly opened page establishes its baseline
// without replaying an earlier browser's album arrival animation.
let observedLibraryRevision=null,newAlbumAction='none',newAlbumToastTimer=0;
const newAlbumToast=root.querySelector('.bf-new-album-toast');
let COVER_SIZE=512;
let PAGE_SIZE=40,DISPLAY_ALBUM_COUNT=30,IDLE_RETURN_MS=30000,MANUAL_SOURCE_IDLE_MS=300000,MENU_TIMEOUT_MS=10000,FRONT_TIMEOUT_MS=10000,RECONNECT_MAX_MS=30000,RANDOM_SCROLL_MAX_MS=3000,SEARCH_LIMIT=100;
const demoAlbums=[['Night Geometry','The Meridian','linear-gradient(145deg,#0f3155,#d14e45)','rgba(244,190,76,.9)','8%','18deg'],['Blue Hours','Harbour Lights','linear-gradient(145deg,#0e223a,#458ca5)','linear-gradient(90deg,#d5eef0 48%,#193a61 48%)','2px','-12deg'],['Still Moving','Northbound','linear-gradient(145deg,#4b1f2c,#de8a55)','rgba(30,16,24,.72)','50%','0deg'],['Parallel Lines','Signal Path','linear-gradient(145deg,#e8dfca,#9c2828)','repeating-linear-gradient(90deg,#181818 0 9px,transparent 9px 18px)','0','24deg'],['After Image','Low Season','linear-gradient(145deg,#192019,#557557)','radial-gradient(circle at 35% 35%,#e0c895 0 12%,transparent 13%),radial-gradient(circle,#182219 0 48%,transparent 49%)','50%','0deg']];
// Stable local IDs also let the visual showcase run on the built-in offline shelf.
demoAlbums.forEach((album,index)=>{album[6]='demo:'+index});
let externalShelfPosition=-1;
let playerPower=null,powerPending=false;let playingSource='unknown',albums=demoAlbums.slice(),orderMode='artistAlbum',desiredOrderMode='artistAlbum',orderBusy=false,nodes=[],renderedWindowAnchor=-1,renderedWindowCount=0,prefetchedWindowPage=-1,playerId='',playingAlbumId=null,progressTimer=0,reconnectTimer=0,reconnectDelay=1000,connecting=false,totalAlbums=albums.length,libraryAlbumCount=albums.length,liveCatalogue=false,loadedBatches=new Set(),loadingBatches=new Map(),catalogueGeneration=0,albumPositionById=new Map(),positionIndexPromise=null,nowAlbumTitle='',nowAlbumArtist='',nowTrackTitle='',nowTrackArtist='',nowTrackNumber='',playbackSeconds=0,trackDuration=0,statusUpdatedAt=performance.now(),searchTimer=0,searchToken=0,idleTimer=0,idleReturnAlbumId=null,lastActivityAt=Date.now();
const SPINE_META_CACHE_LIMIT=1024,SPINE_META_QUEUE_LIMIT=256;
const spineMetaCache=new Map(),spineMetaPending=new Map(),spineMetaBatchQueue=new Map();
const catalogueCodeCache=new Map(),catalogueCodeQueue=new Map();
let catalogueCodeTimer=0,catalogueCodeActive=0,showCatalogueCodes=true;
let catalogueLayoutFrame=0;
function scheduleCatalogueLayout(){
    if(catalogueLayoutFrame||!document.createRange)return;
    catalogueLayoutFrame=requestAnimationFrame(()=>{
        catalogueLayoutFrame=0;
        if(!showCatalogueCodes)return;
        // Measure only after binding, font changes or resizing, never as part
        // of continuous scrolling. Batch reads before writing the offsets.
        const placements=nodes.map(node=>{
            const label=node.label,code=node.catalogue;
            if(!label||!code||code.hidden)return [code,0];
            const range=document.createRange();range.selectNodeContents(label);
            const text=range.getBoundingClientRect(),box=label.getBoundingClientRect();
            const spine=node.el.getBoundingClientRect();
            const codeHeight=code.offsetHeight;
            const fits=label.scrollHeight<=label.clientHeight+1&&text.bottom<=box.bottom+1;
            const spare=fits?Math.max(0,spine.bottom-19-codeHeight-text.bottom-12):0;
            const seed=albumCatalogueSeed(node.album);
            // Keep the imprint in the bottom band even on tall displays.
            const lift=shelfVariety?Math.min(spare,24,spine.height*.06)*((seed%5)/4):0;
            return [code,lift];
        });
        for(const [code,lift] of placements)code?.style.setProperty('--catalogue-lift',lift.toFixed(1)+'px');
    });
}
let spineMetaBatchTimer=0,spineMetaBatchesActive=0,spineMetaGeneration=0;
const albumIndexCache=new Map();
function rememberSpineMeta(url,meta){
    if(!url||!meta)return;
    spineMetaCache.delete(url);spineMetaCache.set(url,meta);
    while(spineMetaCache.size>SPINE_META_CACHE_LIMIT)spineMetaCache.delete(spineMetaCache.keys().next().value);
}
function clearSpineMetadata(){
    catalogueCodeCache.clear();catalogueCodeQueue.clear();
    spineMetaGeneration++;clearTimeout(spineMetaBatchTimer);spineMetaBatchTimer=0;
    // In-flight old-generation requests may still finish, but must not
    // throttle metadata for a newly selected LMS or cleared artwork cache.
    spineMetaBatchesActive=0;
    for(const job of spineMetaBatchQueue.values())job.resolve(null);
    spineMetaBatchQueue.clear();spineMetaCache.clear();spineMetaPending.clear();
}
function indexForAlbumId(id){
    if(id===null||id===undefined)return -1;
    const key=String(id),cached=albumIndexCache.get(key);
    if(cached!==undefined&&albums[cached]&&String(albums[cached][6])===key)return cached;
    const found=albums.findIndex(album=>album&&String(album[6])===key);
    if(found<0)albumIndexCache.delete(key);else albumIndexCache.set(key,found);
    return found;
}
// Both alphabetical shelves use native LMS ordering: artistalbum respects
// ARTISTSORT / ALBUMARTISTSORT (Chris Rea can appear under R), while album
// respects ALBUMSORT. Each mode's LMS textkey identifies the A–Z section.
const alphabetIndex=new Map();
function indexAlbumLetter(album,index){
    if(album?.[13]==='external')return;
    const field=album?.[9]||(orderMode==='album'?album?.[0]:album?.[1]);
    const letter=String(field||'').trim().normalize('NFKD').replace(/[\u0300-\u036f]/g,'').charAt(0).toUpperCase();
    if(!/^[A-Z]$/.test(letter))return;
    const previous=alphabetIndex.get(letter);
    if(previous===undefined||index<previous)alphabetIndex.set(letter,index);
}
function rebuildAlbumIndex(){
    externalShelfPosition=-1;
    albumIndexCache.clear();
    alphabetIndex.clear();
    albums.forEach((album,index)=>{
        if(album?.[13]==='external')externalShelfPosition=index;
        if(album?.[6]!=null)albumIndexCache.set(String(album[6]),index);
        if(album)indexAlbumLetter(album,index);
    });
    rebuildShelfGeometry();
}
let shelfCentres=[],shelfUnits=0,shelfVariety=true;
const spineWeight=album=>shelfVariety&&Number(album?.[17])>1?1.5:1;
function setShelfVariety(value,render=true){
    const enabled=value!==false&&value!=='false';
    root.dataset.shelfVariety=String(enabled);
    if(enabled===shelfVariety)return;
    const oldBounds=boundedShelf()?finiteShelfBounds():null;
    const atStart=oldBounds&&Math.abs(position-oldBounds[0])<.001;
    const atEnd=oldBounds&&Math.abs(position-oldBounds[1])<.001;
    if(render){finishCoverOpening();cancelFollowAnimation()}
    shelfVariety=enabled;rebuildShelfGeometry();
    if(render){
        if(atStart)position=target=finiteShelfBounds()[0];
        else if(atEnd)position=target=finiteShelfBounds()[1];
        else{position=shelfPosition(position);target=shelfPosition(target)}
        draw();scheduleCatalogueLayout();
    }
}
function rebuildShelfGeometry(){
    let edge=-.5;
    shelfCentres=Array.from({length:albums.length},(_,index)=>{
        const width=spineWeight(albums[index]),centre=edge+width/2;edge+=width;return centre;
    });
    shelfUnits=edge+.5;
}
function shelfSpace(index){
    if(shelfCentres.length!==albums.length)rebuildShelfGeometry();
    if(!albums.length)return index;
    const whole=Math.floor(index),i=modulo(whole,albums.length),cycle=Math.floor(whole/albums.length);
    const a=shelfCentres[i]+cycle*shelfUnits;
    const b=i+1<albums.length?shelfCentres[i+1]+cycle*shelfUnits:shelfCentres[0]+(cycle+1)*shelfUnits;
    return a+(b-a)*(index-whole);
}
function shelfIndexAt(space){
    if(shelfCentres.length!==albums.length)rebuildShelfGeometry();
    if(!albums.length)return space;
    const cycle=Math.floor((space-shelfCentres[0])/shelfUnits),local=space-cycle*shelfUnits;
    let lo=0,hi=albums.length;
    while(lo+1<hi){const mid=(lo+hi)>>1;if(shelfCentres[mid]<=local)lo=mid;else hi=mid}
    const a=shelfCentres[lo],b=lo+1<albums.length?shelfCentres[lo+1]:shelfCentres[0]+shelfUnits;
    return cycle*albums.length+lo+(local-a)/(b-a);
}
let position=4,target=4,dragging=false,moved=false,startX=0,startPosition=0,pressedAlbumIndex=null,hoveredAlbumIndex=-1,frontPreviewIndex=-1,frontPreviewAlbum=null,lastPointerClientX=-1,lastPointerClientY=-1,lastX=0,lastTime=0,pointerVelocity=0,playing=false,paused=false,randomAnimating=false,discoveryBusy=false,randomAnimationStart=0,randomAnimationFrom=0,randomAnimationTo=0,randomAnimationDuration=0,raf=0,wheelTimer=0,lastSelected=-1;
const boundedShelf=()=>['recent','indexed','releaseYear'].includes(orderMode)&&catalogueSource==='library';
// The finite shelf stops when the OUTER spines reach the viewport edges.
// Clamping the centre to album 0 / N-1 would leave half the display empty.
const finiteShelfBounds=()=>{
    const visible=Math.max(1,Math.min(DISPLAY_ALBUM_COUNT,totalAlbums));
    const inset=(visible-1)/2;
    shelfSpace(0);
    return [shelfIndexAt(inset),shelfIndexAt(Math.max(inset,shelfUnits-1-inset))];
};
const shelfPosition=value=>{
    if(!boundedShelf())return value;
    // Never scroll past the finite shelf's endpoints, even for an open CD.
    const [first,last]=finiteShelfBounds();
    return clamp(value,first,last);
};
// Snap at the actual half-album shelf endpoints, not the next integer.
// Rounding 14.5 to 15 made the first CD drift away from the left edge.
const snapShelfPosition=value=>{
    if(!boundedShelf())return Math.round(value);
    const [first,last]=finiteShelfBounds();
    if(value<=first+.5)return first;
    if(value>=last-.5)return last;
    return shelfPosition(Math.round(value));
};
const shelfDelta=(index,centre)=>boundedShelf()?shelfSpace(index)-shelfSpace(centre):circularDelta(shelfSpace(index),shelfSpace(centre),shelfUnits||totalAlbums);
const selectedIndex=()=>boundedShelf()?Math.round(shelfPosition(position)):modulo(Math.round(position),totalAlbums),nearestPositionForIndex=index=>boundedShelf()?finitePositionForIndex(index):nearestPosition(index,position,totalAlbums);
function emitStatus(){window.dispatchEvent(new Event('lyrion-carousel-status'))}function setConnection(label,connected){connectionLabel.textContent=label;const startupDetail=root.querySelector('.bf-startup-detail');if(startupDetail&&root.classList.contains('is-starting'))startupDetail.textContent=label;root.dataset.connected=connected?'true':'false';emitStatus()}function albumCountLabel(){const count=totalAlbums-(albums.some(album=>album?.[6]===EXTERNAL_ALBUM_ID)?1:0);return count<libraryAlbumCount?count+' / '+libraryAlbumCount+' albums':count+' albums'}function updateBusyState(){const unavailable=!playerId;powerButton.disabled=unavailable||powerPending||playerPower===null;randomPlay.disabled=randomAnimating||discoveryBusy||orderBusy||libraryRefreshing||unavailable||!totalAlbums;orderToggle.disabled=orderBusy||randomAnimating||libraryRefreshing;play.disabled=previousTrack.disabled=nextTrack.disabled=queueOpen.disabled=unavailable}function catalogueSlot(index){return index+(externalShelfPosition>=0&&index>=externalShelfPosition?1:0)}function batchCount(){return Math.max(1,Math.ceil((totalAlbums-(externalShelfPosition>=0?1:0))/PAGE_SIZE))}
function mapLyrionAlbum(album){const artworkId=album.artwork_track_id,artworkUrl=artworkId?'/api/art/'+encodeURIComponent(artworkId)+'?size='+COVER_SIZE+'&case=realistic-v1&server='+artworkNamespace:'',artworkMetaUrl=artworkId?'/api/art-meta/'+encodeURIComponent(artworkId)+'?v=5&server='+artworkNamespace:'';if(album.spine_metadata?.text_style_version===3)rememberSpineMeta(artworkMetaUrl,album.spine_metadata);return[album.album||album.title||'Untitled',album.artist||'Unknown artist',artworkUrl?`url("${artworkUrl}") center / contain no-repeat`:'linear-gradient(145deg,#303030,#111)','transparent','0','0deg',album.id,true,artworkUrl,album.textkey||'',album.year||'',artworkMetaUrl,album.spine_metadata?.colour_index,undefined,undefined,undefined,undefined,Math.max(Number(album.disccount)||Number(album.discc)||1,Number(album.disc)||1)]}
function mapSpotifyAlbum(album){const artworkUrl=album.artwork?'/api/spotty-art?path='+encodeURIComponent(album.artwork)+'&size='+COVER_SIZE+'&case=realistic-v1':'',artworkMetaUrl=album.artwork?'/api/spotty-art-meta?version=3&path='+encodeURIComponent(album.artwork):'';return[album.title||'Untitled',album.artist||'Unknown artist',artworkUrl?`url("${artworkUrl}") center / contain no-repeat`:'linear-gradient(145deg,#303030,#111)','transparent','0','0deg',album.id||'spotify:'+album.spottyItemId,true,artworkUrl,'',album.year||'',artworkMetaUrl,undefined,'spotify',album.spottyItemId,undefined,spotifyAlbumUrl(album.spotifyUrl)]}
const lmsProvider=createLmsProvider({
    mapAlbum:mapLyrionAlbum,getPlayerId:()=>playerId,getPageSize:()=>PAGE_SIZE,getSearchLimit:()=>SEARCH_LIMIT,
    getDisabledGenres:()=>disabledGenres,getOrderMode:()=>orderMode,getLibraryCount:()=>libraryAlbumCount,
    setLibraryCount:value=>{libraryAlbumCount=value},getPositionIndex:()=>albumPositionById,setPositionIndex:value=>{albumPositionById=value}
});
const spotifyProvider=createSpotifyProvider({mapAlbum:mapSpotifyAlbum,getPlayerId:()=>playerId});
const catalogueProviders={library:lmsProvider,spotify:spotifyProvider};
const currentProvider=()=>catalogueProviders[catalogueSource];

const sourceOrderModes={library:'artistAlbum',spotify:'artistAlbum'};
function rememberSourceOrder(mode){
    sourceOrderModes[catalogueSource]=mode;
    try{
        localStorage.setItem('albumBrowserOrderMode:'+catalogueSource,mode);
        if(catalogueSource==='library')localStorage.setItem('albumBrowserOrderMode',mode);
    }catch(_){}
}
function restoreSourceOrders(){
    try{
        const legacy=localStorage.getItem('albumBrowserOrderMode')||(localStorage.getItem('albumBrowserRandomOrder')==='true'?'random':'artistAlbum');
        for(const source of ['library','spotify']){
            const saved=localStorage.getItem('albumBrowserOrderMode:'+source)||(source==='library'?legacy:'artistAlbum');
            sourceOrderModes[source]=['artistAlbum','album','random','colour','recent','indexed','releaseYear','artistYear'].includes(saved)&&!(source==='spotify'&&['recent','indexed','releaseYear','artistYear'].includes(saved))?saved:'artistAlbum';
        }
    }catch(_){}
    desiredOrderMode=sourceOrderModes[catalogueSource];
}

async function loadSpotifyCatalogue(){
    setConnection('Loading Spotify albums…',true);
    const result=await spotifyProvider.load();
    albums=result.albums;totalAlbums=result.total;libraryAlbumCount=result.libraryCount;catalogueGeneration++;liveCatalogue=result.live;rebuildAlbumIndex();
    loadedBatches=new Set();loadingBatches=new Map();albumPositionById=new Map();positionIndexPromise=null;prefetchedWindowPage=-1;
    orderMode=desiredOrderMode=sourceOrderModes.spotify;updateOrderToggle();
    position=target=0;hoveredAlbumIndex=-1;lastSelected=-1;closeFrontPreview();await setDisplayOrder(sourceOrderModes.spotify);setConnection(albumCountLabel()+' · Spotify',true);
}

let spottyAvailable=null;
function updateSourceButtons(){sourceButtons.forEach(button=>{
    const spotify=button.dataset.source==='spotify',active=button.dataset.source===catalogueSource;
    button.classList.toggle('is-active',active);button.setAttribute('aria-pressed',String(active));
    button.disabled=orderBusy||libraryRefreshing||(spotify&&spottyAvailable!==true);
    button.title=spotify?(spottyAvailable===false?'Spotify requires the Spotty plugin on LMS':spottyAvailable===null?'Checking Spotty availability…':'Browse Spotify albums'):'Browse LMS albums';
})}
async function checkSpottyAvailability(){
    const generation=connectionGeneration;
    try{
        const result=await rpc('0',['can','spotty','items','?']);
        if(generation!==connectionGeneration)return;
        spottyAvailable=Number(result._can)===1;
    }catch(_){if(generation!==connectionGeneration)return;spottyAvailable=null;}
    if(spottyAvailable!==true&&catalogueSource==='spotify'){
        clearSourceBrowseHold();
        catalogueSource='library';
        try{localStorage.setItem('albumBrowserSource','library')}catch(_){}
    }
    updateSourceButtons();
}

// A deliberate source choice belongs to THIS viewer. It temporarily takes
// priority over the shared player's playback source while the viewer is active.
// Automatic source changes never arm this override.
let sourceBrowseDeadline=0,sourceBrowseTimer=0;
function sourceBrowseHeld(){
    return sourceBrowseDeadline>0&&performance.now()<sourceBrowseDeadline;
}
function clearSourceBrowseHold(){
    clearTimeout(sourceBrowseTimer);sourceBrowseTimer=0;sourceBrowseDeadline=0;
}
function scheduleSourceBrowseExpiry(){
    clearTimeout(sourceBrowseTimer);sourceBrowseTimer=0;
    if(!sourceBrowseHeld()){
        sourceBrowseDeadline=0;
        void followPlayingSource();
        return;
    }
    sourceBrowseTimer=setTimeout(()=>{
        sourceBrowseTimer=0;
        if(sourceBrowseHeld()){scheduleSourceBrowseExpiry();return}
        sourceBrowseDeadline=0;
        void followPlayingSource();
    },Math.max(1,sourceBrowseDeadline-performance.now()));
}
function armSourceBrowseHold(){
    if(MANUAL_SOURCE_IDLE_MS<=0){clearSourceBrowseHold();return}
    sourceBrowseDeadline=performance.now()+MANUAL_SOURCE_IDLE_MS;
    scheduleSourceBrowseExpiry();
}

async function setCatalogueSource(source,{manual=false,demo=false}={}){
    if(source==='spotify'&&spottyAvailable===false)return;
    if(orderBusy||libraryRefreshing)return;
    if(source===catalogueSource){
        if(manual&&!demo){armSourceBrowseHold();if(MANUAL_SOURCE_IDLE_MS===0)void followPlayingSource()}
        return;
    }
    // Set the hold *before* loading the other catalogue, preventing live
    // player updates from immediately reversing an explicit user choice.
    const oldDeadline=sourceBrowseDeadline;
    if(manual&&!demo)armSourceBrowseHold();
    const previous=catalogueSource,previousDesired=desiredOrderMode;catalogueSource=source==='spotify'?'spotify':'library';desiredOrderMode=sourceOrderModes[catalogueSource];updateSourceButtons();sourceButtons.forEach(b=>b.disabled=true);
    try{
        if(catalogueSource==='spotify')await loadSpotifyCatalogue();else await loadInitialCatalogue();
        // Catalogue loading rebuilds the shelf. Retain live radio's virtual
        // jewel case even when the user switches Library/Spotify manually.
        syncExternalShelf();
        if(!demo)try{localStorage.setItem('albumBrowserSource',catalogueSource)}catch(_){}
        // A source switch replaces the catalogue, so resolve Now Playing again
        // against the newly loaded source. If that album exists here, move
        // straight to it and open/pin its jewel case.
        if(hasPlaybackAlbum()&&!demo){
            let i=playingCarouselIndex();
            if(i<0&&catalogueSource==='library'&&playingAlbumId)i=await locateAlbum(playingAlbumId,false);
            if(i>=0){
                followingNowPlaying=false;cancelFollowAnimation();pinnedRequest++;
                closeFrontPreview(true);
                const arrived=await scrollToAlbumIndex(i);
                if(arrived){
                    position=target=nearestPositionForIndex(i);
                    renderAlbums();draw();openFrontPreview(albums[i],i);target=nearestPositionForIndex(i);schedule();
                }
            }else{
                // Now Playing does not belong to the newly selected catalogue:
                // don't leave the previous library's pinned cover on screen.
                followingNowPlaying=false;cancelFollowAnimation();pinnedRequest++;
                closeFrontPreview(true);updateMeta(true);
            }
        }
    }
    catch(error){catalogueSource=previous;desiredOrderMode=previousDesired;if(manual){clearSourceBrowseHold();if(oldDeadline>performance.now()){sourceBrowseDeadline=oldDeadline;scheduleSourceBrowseExpiry()}}updateSourceButtons();setConnection(error.message||'Could not change music source',false)}
    finally{updateSourceButtons();updateBusyState();if(manual&&!demo&&MANUAL_SOURCE_IDLE_MS===0)void followPlayingSource()}
}

// Each browser has its own catalogue view, but playback belongs to the shared
// LMS player. Follow a source change without relying on cross-tab storage events.
let sourceFollowPending=false,sourceFollowAttempt='',sourceFollowAttemptAt=-Infinity,spotifyFollowAttempt='',spotifyFollowStartedAt=-Infinity;
async function resolveSpotifyPlayingAlbum(){
    if(catalogueSource!=='spotify'||playingSource!=='spotify'||!hasPlaybackAlbum()||!nowAlbumTitle||playingCarouselIndex()>=0)return;
    const title=nowAlbumTitle,artist=nowAlbumArtist,expectedPlayer=playerId,connection=connectionGeneration,generation=catalogueGeneration;
    const key=expectedPlayer+'|'+title+'|'+artist;
    if(spotifyFollowAttempt===key&&performance.now()-spotifyFollowStartedAt<30000)return;
    spotifyFollowAttempt=key;spotifyFollowStartedAt=performance.now();
    try{
        const result=await spotifyProvider.search(title+' '+artist);
        if(connection!==connectionGeneration||generation!==catalogueGeneration||playerId!==expectedPlayer||catalogueSource!=='spotify'||playingSource!=='spotify'||!hasPlaybackAlbum()||nowAlbumTitle!==title||nowAlbumArtist!==artist)return;
        const norm=value=>String(value||'').trim().toLocaleLowerCase();
        const match=result.albums.find(album=>norm(album[0])===norm(title)&&(!artist||norm(album[1])===norm(artist)));
        if(!match)return;
        let index=indexForAlbumId(match[6]);
        if(index<0){match[15]='now-playing';albums.push(match);totalAlbums=albums.length;catalogueGeneration++;rebuildAlbumIndex();index=albums.length-1;renderAlbums();draw()}
        playingAlbumId=albums[index][6];await ensurePlayingCover();await returnToPlayingAlbum(true);
    }catch(_){/* Keep playback independent of a temporary Spotty lookup failure. */}
}

async function followPlayingSource(){if(demoActive)return;
    if(!hasPlaybackAlbum()||!playerId||!['library','spotify'].includes(playingSource))return;
    if(catalogueSource===playingSource){sourceFollowAttempt='';await resolveSpotifyPlayingAlbum();return}
    if(sourceBrowseHeld())return;
    if(sourceFollowPending||orderBusy||libraryRefreshing)return;
    const key=playerId+'|'+playingSource+'|'+nowAlbumTitle;
    // A failed or incomplete source switch must be retryable. In particular,
    // another browser can start Spotify while this viewer is showing radio.
    const now=performance.now();
    if(sourceFollowAttempt===key&&now-sourceFollowAttemptAt<5000)return;
    sourceFollowAttempt=key;sourceFollowAttemptAt=now;sourceFollowPending=true;
    try{await setCatalogueSource(playingSource);await resolveSpotifyPlayingAlbum()}
    finally{
        sourceFollowPending=false;
        if(catalogueSource===playingSource)sourceFollowAttempt='';
    }
}

const orderLabels={artistAlbum:'Artist → Album',album:'Album → Artist',random:'Random',colour:'Spine Colour',recent:'New Music (LMS)',indexed:'Recently Added',releaseYear:'Release Year (LMS)',artistYear:'Artist → Release Year'};
function updateOrderToggle(){const label=orderLabels[orderMode];orderToggle.dataset.mode=orderMode;orderToggle.title='Album order: '+label;orderToggle.setAttribute('aria-label','Album order: '+label+'. Open order options');orderToggle.setAttribute('aria-expanded',String(!orderMenu.hidden));orderToggle.setAttribute('aria-pressed',String(orderMode==='random'));orderMenu.querySelectorAll('[data-order]').forEach(button=>{button.setAttribute('aria-checked',String(button.dataset.order===orderMode));button.disabled=catalogueSource==='spotify'&&['recent','indexed','releaseYear','artistYear'].includes(button.dataset.order)})}
function closeOrderMenu(){orderMenu.hidden=true;updateOrderToggle()}
function openOrderMenu(){closeAlbumMenu();const rect=orderToggle.getBoundingClientRect();orderMenu.hidden=false;orderMenu.style.left=Math.max(12,Math.min(rect.left,window.innerWidth-orderMenu.offsetWidth-12))+'px';orderMenu.style.bottom=Math.max(12,window.innerHeight-rect.top+8)+'px';updateOrderToggle();orderMenu.querySelector(`[data-order="${orderMode}"]`)?.focus()}
async function setDisplayOrder(mode){
    if(catalogueSource==='spotify'){
        if(!Object.prototype.hasOwnProperty.call(orderLabels,mode)||mode==='recent'||mode==='indexed'||mode==='releaseYear'||mode==='artistYear')return;
        const selected=albums[selectedIndex()]?.[6]; orderMode=desiredOrderMode=mode;
        if(mode==='random')albums.sort(()=>Math.random()-.5);
        else if(mode==='colour')mode='artistAlbum';
        if(mode!=='random')albums.sort((a,b)=>(mode==='album'?(a[0]+'\0'+a[1]):(a[1]+'\0'+a[0])).localeCompare(mode==='album'?(b[0]+'\0'+b[1]):(b[1]+'\0'+b[0])));
        // Re-sort only real Spotify records; radio is a temporary overlay.
        albums=albums.filter(album=>album?.[13]!=='external');totalAlbums=albums.length;
        rebuildAlbumIndex();syncExternalShelf();const i=indexForAlbumId(selected);position=target=i>=0?i:0;if(!demoActive)rememberSourceOrder(orderMode);updateOrderToggle();renderAlbums();draw();return;
    }
    if(orderBusy||randomAnimating||!Object.prototype.hasOwnProperty.call(orderLabels,mode))return;
    const generation=catalogueGeneration,selected=albums[selectedIndex()]?.[6];
    orderBusy=true;cancelFollowAnimation();updateBusyState();
    try{
        setConnection('Preparing album order…',true);
        const query=new URLSearchParams({order:mode});
        for(const genreId of disabledGenres)query.append('exclude_genre_id',genreId);
        const response=await fetch('/api/catalogue?'+query,{cache:'no-store'});
        if(!response.ok)throw Error('Could not prepare catalogue; restart the updated server');
        const result=await response.json();
        if(generation!==catalogueGeneration)return;
        albums=(result.albums_loop||[]).map(mapLyrionAlbum);totalAlbums=albums.length;
        const preparedCount=Number(result.library_count),preparedCreated=Number(result.snapshot_created);
        preparedCatalogueRevision=typeof result.catalogue_revision==='string'?result.catalogue_revision:null;
        if(observedLibraryRevision===null&&preparedCatalogueRevision)
            observedLibraryRevision=preparedCatalogueRevision;
        preparedCatalogueCount=Number.isSafeInteger(preparedCount)&&preparedCount>=0?preparedCount:null;
        preparedCatalogueCreated=Number.isFinite(preparedCreated)&&preparedCreated>0?preparedCreated:null;
        // Set the new order before indexing its corresponding A–Z sort groups.
        orderMode=desiredOrderMode=mode;
        libraryAlbumCount=Number(result.library_count)||Math.max(libraryAlbumCount,totalAlbums);rebuildAlbumIndex();
        // Restoring the virtual CD must not depend on another status event.
        syncExternalShelf();
        loadedBatches=new Set(Array.from({length:batchCount()},(_,i)=>i));
        if(!demoActive)rememberSourceOrder(mode);
        updateOrderToggle();
        const playingIndex=hasPlaybackAlbum()?playingCarouselIndex():-1;
        const nextIndex=playingIndex>=0?playingIndex:selected!=null?indexForAlbumId(selected):selectedIndex();
        if(nextIndex>=0)position=target=shelfPosition(nextIndex);
        hoveredAlbumIndex=-1;lastSelected=-1;renderAlbums();draw();
        if(playingIndex>=0&&!demoActive){openFrontPreview(albums[playingIndex],playingIndex);target=nearestPositionForIndex(playingIndex);schedule()}
        if(mode==='colour')setConnection(albumCountLabel()+' · colour order',true);
    }finally{
        if(generation===catalogueGeneration){
            orderBusy=false;updateBusyState();
            if(genreRefreshPending){genreRefreshPending=false;setDisplayOrder(orderMode).catch(error=>setConnection(error.message||'Could not filter genres',false))}
            else if(libraryRefreshPending&&!libraryRefreshing&&!randomAnimating){
                handleLibraryEvent();
            }
            if(!demoActive&&hasPlaybackAlbum()&&playingSource!==catalogueSource)void followPlayingSource();
        }
    }
}
// Keep nearby decoded covers warm without downloading the entire library.
const warmCovers=new Map(),warmingCovers=new Map();
let coverQueue=[],coverWindowKey='';
function prefetchCoverWindow(index){
    if(!totalAlbums)return;
    const urls=[0,1,-1,2,-2,3,-3,4,-4].map(offset=>{const i=index+offset;return albums[boundedShelf()?i:modulo(i,totalAlbums)]?.[8]}).filter(Boolean);
    const key=urls.join('|');if(key===coverWindowKey)return;
    coverWindowKey=key;
    for(const url of urls){if(warmCovers.has(url)){const image=warmCovers.get(url);warmCovers.delete(url);warmCovers.set(url,image)}}
    coverQueue=[...new Set(urls)].filter(url=>!warmCovers.has(url)&&!warmingCovers.has(url));
    pumpCoverQueue();
}
function pumpCoverQueue(){
    while(warmingCovers.size<2&&coverQueue.length){
        const url=coverQueue.shift(),image=new Image();
        warmingCovers.set(url,image);
        image.decoding='async';image.fetchPriority='low';
        const finish=success=>{
            image.onload=image.onerror=null;warmingCovers.delete(url);
            if(success){warmCovers.set(url,image);while(warmCovers.size>24)warmCovers.delete(warmCovers.keys().next().value)}
            pumpCoverQueue();
        };
        image.onload=()=>finish(true);image.onerror=()=>finish(false);image.src=url;
    }
}
function scheduleSpineMetaBatch(){
    if(spineMetaBatchTimer||!spineMetaBatchQueue.size||spineMetaBatchesActive>=2)return;
    spineMetaBatchTimer=setTimeout(()=>{spineMetaBatchTimer=0;flushSpineMetaBatch()},0);
}
async function flushSpineMetaBatch(){
    if(!spineMetaBatchQueue.size||spineMetaBatchesActive>=2)return;
    const jobs=[...spineMetaBatchQueue.values()].slice(0,64);
    for(const job of jobs)spineMetaBatchQueue.delete(job.url);
    spineMetaBatchesActive++;
    const generation=spineMetaGeneration;
    scheduleSpineMetaBatch(); // Up to two batches in flight.
    let result=null;
    try{
        const response=await fetch('/api/art-meta',{
            method:'POST',headers:{'Content-Type':'application/json','X-Lyrion-Request':'1'},
            body:JSON.stringify({artwork_ids:jobs.map(job=>job.id)})
        });
        if(response.ok)result=(await response.json()).metadata||null;
    }catch(_){/* Missing spine metadata must never prevent browsing. */}
    for(const job of jobs){
        const meta=job.generation===spineMetaGeneration?result?.[job.id]||null:null;
        if(meta)rememberSpineMeta(job.url,meta);
        if(spineMetaPending.get(job.url)===job.promise)spineMetaPending.delete(job.url);
        job.resolve(meta);
    }
    if(generation===spineMetaGeneration)spineMetaBatchesActive--;
    scheduleSpineMetaBatch();
}
function fetchSpineMeta(album){
    const url=album?.[11];if(!url)return Promise.resolve(null);
    if(spineMetaCache.has(url)){
        const meta=spineMetaCache.get(url);
        rememberSpineMeta(url,meta);return Promise.resolve(meta);
    }
    if(spineMetaPending.has(url))return spineMetaPending.get(url);
    const match=/^\/api\/art-meta\/([^?]+)/.exec(url);
    let id=null;
    if(match){try{id=decodeURIComponent(match[1])}catch(_){}}
    if(id&&/^[A-Za-z0-9._:@%-]+$/.test(id)){
        let resolve;const promise=new Promise(done=>{resolve=done});
        spineMetaPending.set(url,promise);
        spineMetaBatchQueue.set(url,{url,id,promise,resolve,generation:spineMetaGeneration});
        // Browsing can outrun metadata processing. Drop old, no-longer-visible
        // queued requests instead of retaining one for every library album.
        while(spineMetaBatchQueue.size>SPINE_META_QUEUE_LIMIT){
            const [expiredUrl,expired]=spineMetaBatchQueue.entries().next().value;
            spineMetaBatchQueue.delete(expiredUrl);
            if(spineMetaPending.get(expiredUrl)===expired.promise)spineMetaPending.delete(expiredUrl);
            expired.resolve(null);
        }
        scheduleSpineMetaBatch();
        return promise;
    }
    // Spotify's existing metadata endpoint is not part of the LMS batch API.
    const generation=spineMetaGeneration;
    const pending=fetch(url,{cache:'force-cache'})
        .then(response=>response.ok?response.json():null)
        .then(meta=>{
            if(generation!==spineMetaGeneration)return null;
            if(meta)rememberSpineMeta(url,meta);
            return meta;
        }).catch(()=>null).finally(()=>{
            if(spineMetaPending.get(url)===pending)spineMetaPending.delete(url);
        });
    spineMetaPending.set(url,pending);return pending;
}
function catalogueInk(background,title){
    const luminance=hex=>{
        const rgb=(/^#[0-9a-f]{6}$/i.test(hex||'')?hex:'#202628').slice(1).match(/../g).map(v=>{
            const c=parseInt(v,16)/255;return c<=.04045?c/12.92:Math.pow((c+.055)/1.055,2.4);
        });
        return rgb[0]*.2126+rgb[1]*.7152+rgb[2]*.0722;
    };
    const bg=luminance(background),contrast=ink=>{
        const value=luminance(ink);return (Math.max(bg,value)+.05)/(Math.min(bg,value)+.05);
    };
    // Quiet stone/slate inks distinguish the imprint from the coloured title.
    const candidates=['#bcb6aa','#4b5057','#e1dcd2','#272c33','#ffffff','#000000'];
    return candidates.find(ink=>ink!==title?.toLowerCase()&&contrast(ink)>=4.5)||'#ffffff';
}
function loadSpineMeta(album,element){
    const url=album?.[11],index=element.dataset.index;
    const cached=spineMetaCache.get(url);
    // Bind cached colours before yielding, without flashing the pooled node's
    // previous colour or a temporary grey fallback.
    element.style.setProperty('--spine-color',cached?.spine_color||'#202628');
    element.style.setProperty('--spine-text',cached?.text_color||'#f5f2ea');
    element.style.setProperty('--catalogue-ink',catalogueInk(cached?.spine_color||'#202628',cached?.text_color||'#f5f2ea'));
    element.style.setProperty('--spine-font-family',cached?.spine_font||'Arial,Helvetica,sans-serif');
    if(cached){
        rememberSpineMeta(url,cached);
        if(Number.isFinite(cached.colour_index))album[12]=cached.colour_index;
        scheduleCatalogueLayout();return;
    }
    fetchSpineMeta(album).then(meta=>{
        // A pooled element may already represent another album by the time an
        // asynchronous metadata batch finishes. Never recolour the new spine.
        if(element.dataset.index!==index||element._boundAlbum!==album||album[11]!==url)return;
        if(meta?.spine_color)element.style.setProperty('--spine-color',meta.spine_color);
        if(meta?.text_color)element.style.setProperty('--spine-text',meta.text_color);
        if(meta)element.style.setProperty('--catalogue-ink',catalogueInk(meta.spine_color,meta.text_color));
        if(meta?.spine_font)element.style.setProperty('--spine-font-family',meta.spine_font);
        if(Number.isFinite(meta?.colour_index))album[12]=meta.colour_index;
        scheduleCatalogueLayout();
    });
}
const measuredFrontCase=frontPreview.querySelector('.bf-front-case');
let cachedFrontCaseWidth=null;
let coverOpening=null;
function finishCoverOpening(completed=false){
    if(!coverOpening)return;
    const motion=coverOpening;
    coverOpening=null;
    frontPreview.dataset.opening='false';
    if(motion.closing){
        if(completed)completeFrontPreviewClose(motion.suppressReopen);
        else resumeFrontTimeout();
        motion.resolve(completed);
    }
}
function coverOpeningProgress(){
    const motion=coverOpening;
    const progress=clamp((performance.now()-coverOpening.start)/320,0,1);
    const eased=1-Math.pow(1-progress,3);
    const amount=motion.closing?motion.from*(1-eased):eased;
    if(progress===1)finishCoverOpening(true);
    return amount;
}
function invalidateFrontCaseWidth(){cachedFrontCaseWidth=null}
function frontCaseWidth(){
    if(cachedFrontCaseWidth===null)
        cachedFrontCaseWidth=measuredFrontCase?.offsetWidth||0;
    return cachedFrontCaseWidth;
}
function shelfPitch(){return stage.clientWidth/Math.max(1,Math.min(DISPLAY_ALBUM_COUNT,totalAlbums))}
function finiteShelfLayout(){
    const [first,last]=finiteShelfBounds(),pitch=shelfPitch();
    const extra=!frontPreview.hidden&&frontPreviewIndex>=0?Math.max(0,frontCaseWidth()-pitch*spineWeight(albums[frontPreviewIndex])):0;
    const range=shelfSpace(last)-shelfSpace(first);
    return {first,range,pitch,extra,scrollPitch:range>0?pitch+extra/range:pitch};
}
function finitePositionForIndex(index){
    const {first,pitch,extra,scrollPitch}=finiteShelfLayout();
    const before=index>frontPreviewIndex?extra:index===frontPreviewIndex?extra/2:0;
    return shelfPosition(shelfIndexAt(shelfSpace(first)+((shelfSpace(index)-shelfSpace(first))*pitch+before)/scrollPitch));
}
function shelfWindowCount(){
    // An open cover displaces neighbouring spines by up to half its width.
    // Keep enough extra albums beyond both edges to fill that displacement.
    const pitch=shelfPitch();
    const coverWidth=!frontPreview.hidden?frontCaseWidth():0;
    const buffer=Math.ceil(Math.max(0,coverWidth-pitch)/(2*Math.max(1,pitch)))+2;
    return Math.min(albums.length,DISPLAY_ALBUM_COUNT+2*buffer);
}
// Reuse the same bounded DOM pool as the visible window advances. Album
// changes or style switches rebind content; ordinary scrolling moves nodes.
function setCatalogueVisibility(value){
    showCatalogueCodes=value!==false&&value!=='false';
    root.dataset.catalogueCodes=String(showCatalogueCodes);
    if(!showCatalogueCodes)catalogueCodeQueue.clear();
    else nodes.forEach(node=>bindCatalogueCode(node,node.album));
    scheduleCatalogueLayout();
}
function scheduleCatalogueCodes(){
    if(!showCatalogueCodes||catalogueCodeTimer||catalogueCodeActive>=2||!catalogueCodeQueue.size)return;
    catalogueCodeTimer=setTimeout(()=>{catalogueCodeTimer=0;void flushCatalogueCodes()},30);
}
function catalogueCodeLines(code){
    const text=code.trim().replace(/\s+/g,' ');
    if(text.length<2)return text;
    const longCode=text.replace(/\s/g,'').length>10;
    // Prefer spaces, punctuation and letter/number boundaries, then balance
    // the line lengths. Keep every non-space character of the original code.
    const penalty=i=>/\s/.test(text[i-1]+text[i])?0:
        /[-/\.]/.test(text[i-1])?2:
        /[A-Za-z]/.test(text[i-1])!==/[A-Za-z]/.test(text[i])?4:40;
    let best=null,bestScore=Infinity;
    const consider=cuts=>{
        const ends=[0,...cuts,text.length],lines=ends.slice(1).map((end,i)=>text.slice(ends[i],end).trim());
        if(lines.some(line=>!line||/^[-/.]+$/.test(line)))return;
        const lengths=lines.map(line=>line.length),max=Math.max(...lengths),min=Math.min(...lengths);
        const score=max*5+(max-min)*.5+cuts.reduce((sum,i)=>sum+penalty(i),0)+(lines.length-2)*7+
            lines.filter(line=>/^[-/.]/.test(line)).length*20+
            (longCode?Math.pow(Math.max(0,max-6),2)*40:0);
        if(score<bestScore){bestScore=score;best=lines}
    };
    for(let i=1;i<text.length;i++){
        consider([i]);
        for(let j=i+1;j<text.length;j++)consider([i,j]);
    }
    return (best||[text]).join('\n');
}
function setCatalogueCode(node,code){
    const text=typeof code==='string'?code.trim():'';
    node.catalogue.hidden=!text;
    node.el.toggleAttribute('data-has-catalogue',!!text);
    const lines=catalogueCodeLines(text);
    node.catalogue.textContent=lines;
    node.catalogue.style.setProperty('--catalogue-chars',Math.max(...lines.split('\n').map(line=>line.length)));
    node.catalogue.title=text?'Catalogue number: '+text:'';
    node.catalogue.style.setProperty('--catalogue-lift','0px');
    scheduleCatalogueLayout();
}
async function flushCatalogueCodes(){
    if(!showCatalogueCodes)return;
    const jobs=[...catalogueCodeQueue.entries()].slice(0,64),generation=spineMetaGeneration;
    for(const [id] of jobs)catalogueCodeQueue.delete(id);
    catalogueCodeActive++;scheduleCatalogueCodes();
    try{
        const response=await fetch('/api/catalogue-codes',{
            method:'POST',headers:{'Content-Type':'application/json','X-Lyrion-Request':'1'},
            body:JSON.stringify({album_ids:jobs.map(([id])=>id)})
        });
        if(!response.ok)return;
        const {codes}=await response.json();
        if(generation!==spineMetaGeneration)return;
        for(const [id] of jobs){
            const code=typeof codes?.[id]==='string'?codes[id]:'';
            catalogueCodeCache.delete(id);catalogueCodeCache.set(id,code);
            while(catalogueCodeCache.size>2048)catalogueCodeCache.delete(catalogueCodeCache.keys().next().value);
            for(const node of nodes){
                if(node.album?.[13]!=='spotify'&&String(node.album?.[6])===id){
                    setCatalogueCode(node,code);
                }
            }
        }
    }catch(_){/* Missing release metadata must never interrupt browsing. */}
    finally{catalogueCodeActive--;scheduleCatalogueCodes()}
}
function bindCatalogueCode(node,album){
    const id=String(album[6]),local=album[13]!=='spotify'&&/^\d{1,12}$/.test(id);
    const code=local?catalogueCodeCache.get(id):'';
    setCatalogueCode(node,code);
    if(showCatalogueCodes&&local&&!catalogueCodeCache.has(id)){
        catalogueCodeQueue.set(id,true);
        while(catalogueCodeQueue.size>256)catalogueCodeQueue.delete(catalogueCodeQueue.keys().next().value);
        scheduleCatalogueCodes();
    }
}
function albumCatalogueSeed(album){
    // Stable positioning across sorting and pooled-node reuse.
    const key=(album[13]||'library')+':'+(album[6]??(album[1]+'\n'+album[0]));
    let hash=2166136261;
    for(let i=0;i<key.length;i++)hash=Math.imul(hash^key.charCodeAt(i),16777619);
    return hash>>>0;
}
function bindAlbumNode(node,album,index){
    const el=node.el;
    node.index=index;node.album=album;node.order=orderMode;
    node.cachedPitch=null;
    el._boundAlbum=album;
    el.className='bf-album cursor-interaction'+(album[7]?' is-live':'');
    el.role='option';
    el.dataset.index=String(index);
    el.dataset.discCount=String(album[17]||1);
    el.dataset.caseType=Number(album[17])>1?'multi':'single';
    el.dataset.labelAlign=(albumCatalogueSeed(album)&1)?'start':'center';
    el.dataset.printStyle=['regular','bold','condensed'][(albumCatalogueSeed(album)>>>3)%3];
    el.dataset.wear=['none','light','none','none','scuffed','none'][(albumCatalogueSeed(album)>>>7)%6];
    el.dataset.catalogueStyle=['sans','serif','mono'][(albumCatalogueSeed(album)>>>13)%3];
    el.setAttribute('aria-label',album[0]+' by '+(album[1]||'Unknown artist'));
    el.dataset.spineLabel=(orderMode==='artistAlbum'||orderMode==='artistYear')?(album[1]||'Unknown artist')+' — '+album[0]:album[0]+' — '+(album[1]||'Unknown artist');
    el.title=el.getAttribute('aria-label');
    el.style.setProperty('--art',album[2]);
    if(!node.label){
        const label=document.createElement('span');label.className='bf-spine-label';
        el.append(label);node.label=label;
        node.artistLabel=document.createElement('span');node.artistLabel.className='bf-spine-artist';
        node.titleLabel=document.createElement('span');node.titleLabel.className='bf-spine-title';
        node.separator=document.createElement('span');node.separator.className='bf-spine-separator';
        node.separator.textContent=' — ';
        const shell=document.createElement('img');shell.className='bf-spine-shell';
        shell.src='/assets/jewel-case-spine-v1.svg';shell.alt='';
        shell.setAttribute('aria-hidden','true');shell.draggable=false;
        el.append(shell);
        const wear=document.createElement('span');wear.className='bf-spine-wear';
        wear.setAttribute('aria-hidden','true');el.append(wear);
        const binding=document.createElement('span');binding.className='bf-spine-binding';
        binding.setAttribute('aria-hidden','true');el.append(binding);
        const catalogue=document.createElement('span');catalogue.className='bf-spine-catalogue';
        catalogue.setAttribute('aria-hidden','true');
        el.append(catalogue);node.catalogue=catalogue;
    }
        bindCatalogueCode(node,album);
        node.artistLabel.textContent=album[1]||'Unknown artist';
        node.titleLabel.textContent=album[0]||'Untitled';
        node.label.replaceChildren(...((orderMode==='artistAlbum'||orderMode==='artistYear')
            ?[node.artistLabel,node.separator,node.titleLabel]
            :[node.titleLabel,node.separator,node.artistLabel]));
        node.label.title=node.label.textContent;
        loadSpineMeta(album,el);
}
function renderAlbums(){
    const count=shelfWindowCount(),anchor=selectedIndex();
    const desired=[];
    for(let offset=0;offset<count;offset++){
        const rawIndex=anchor+offset-Math.floor(count/2);
        const index=boundedShelf()?rawIndex:modulo(rawIndex,totalAlbums);
        if(index>=0&&index<totalAlbums&&albums[index])desired.push(index);
    }
    const desiredSet=new Set(desired);
    const retained=new Map(nodes.filter(node=>desiredSet.has(node.index)).map(node=>[node.index,node]));
    const spare=nodes.filter(node=>!desiredSet.has(node.index));
    const next=[];
    for(const index of desired){
        const album=albums[index];
        let node=retained.get(index);
        if(!node)node=spare.pop()||{el:document.createElement('div'),index:-1,album:null,order:null,cachedPitch:null};
        if(node.album!==album||node.order!==orderMode||node.index!==index){
            bindAlbumNode(node,album,index);
        }
        if(node.el.parentElement!==stage&&node.el.parent!==stage)stage.append(node.el);
        next.push(node);
    }
    spare.forEach(node=>node.el.remove());
    nodes=next;
    renderedWindowAnchor=anchor;renderedWindowCount=count;
}
let shelfDomFrame=0;
function syncShelfDom(){
    shelfDomFrame=0;
    const opening=coverOpening?coverOpeningProgress():1;
    if(!frontPreview.hidden&&frontPreviewAlbum){
        const atIndex=albums[frontPreviewIndex];
        if(atIndex!==frontPreviewAlbum&&
           !(atIndex&&frontPreviewAlbum[6]!=null&&String(atIndex[6])===String(frontPreviewAlbum[6]))){
            frontPreviewIndex=frontPreviewAlbum[6]!=null?
                indexForAlbumId(frontPreviewAlbum[6]):albums.indexOf(frontPreviewAlbum);
        }
    }
    updateShelfWindow();
    if(!nodes.length)return;
    const pitch=shelfPitch(),frontCase=frontPreview.querySelector('.bf-front-case');
    const open=!frontPreview.hidden&&frontPreviewIndex>=0;
    const frontDelta=open?shelfDelta(frontPreviewIndex,position):0;
    const frontWidth=frontCaseWidth();
    const gapShift=open?Math.max(0,(frontWidth-pitch*spineWeight(albums[frontPreviewIndex]))/2)*opening:0;
    let layoutShift=0;
    if(open&&boundedShelf()){
        const {first,range}=finiteShelfLayout();
        const progress=range>0?clamp((shelfSpace(position)-shelfSpace(first))/range,0,1):.5;
        layoutShift=gapShift*(1-2*progress);
    }
    const coverX=frontDelta*pitch+layoutShift;
    frontPreview.style.transformOrigin=boundedShelf()?(stage.clientWidth/2+coverX)+'px center':'50% 50%';
    if(frontCase){
        if(opening<1){
            const spineScale=frontWidth>0?Math.min(1,pitch*spineWeight(albums[frontPreviewIndex])/frontWidth):1;
            const ratio=spineScale+(1-spineScale)*opening;
            const perspective=Math.max(1200,frontWidth*2),depth=frontWidth/(2*perspective),depthSquared=depth*depth;
            const cosine=clamp(2*ratio*(1-depthSquared)/(1+Math.sqrt(1-4*ratio*ratio*depthSquared*(1-depthSquared))),0,1);
            const sine=Math.sqrt(1-cosine*cosine),angle=Math.acos(cosine)*180/Math.PI;
            const offset=frontWidth*ratio*depth*sine/2,heightScale=(.98+.02*opening)*(1-depth*sine);
            frontCase.style.transform=`translate3d(${coverX+offset}px,${-6*(1-opening)}px,0) perspective(${perspective}px) rotateY(${angle}deg) scaleY(${heightScale})`;
        }else frontCase.style.transform=`translate3d(${coverX}px,0,0)`;
    }
    nodes.forEach(node=>{
        const d=shelfDelta(node.index,position),width=pitch*spineWeight(node.album);
        const sideShift=(d<frontDelta?-gapShift:d>frontDelta?gapShift:0)+layoutShift;
        const hiddenSpine=open&&node.index===frontPreviewIndex;
        node.el.toggleAttribute('data-front-preview',hiddenSpine);
        if(node.cachedPitch!==width){
            node.el.style.setProperty('width',width+'px','important');
            node.el.style.setProperty('--spine-width',width+'px');
            node.el.style.setProperty('--spine-font-size',Math.min(17,Math.max(10,(width-8)*.56))+'px');
            node.cachedPitch=width;
            scheduleCatalogueLayout();
        }
        node.el.style.setProperty('transform',`translate3d(${d*pitch-width/2+sideShift}px,0,0)`,'important');
        node.el.style.zIndex=String(100-Math.round(Math.abs(d)));
        node.el.style.opacity=hiddenSpine?'0':String(clamp(1-Math.max(0,Math.abs(d)-nodes.length*.36)*.12,.18,1));
        node.el.style.pointerEvents=hiddenSpine?'none':Math.abs(d)<nodes.length/2?'auto':'none';
    });
    updateHoveredAlbumFromPoint();
}
const KEEP_PLAYING_OPEN=true;
let pinnedRequest=0;
let frontTimer=0,frontTimeoutRemaining=0,frontTimeoutDeadline=0,frontTimeoutSuspended=false,followingNowPlaying=false,followRequest=0,followAnimation=null;
function hasPlaybackAlbum(){return playing||paused}
function playingCarouselIndex(){
    if(!hasPlaybackAlbum())return -1;
    if(playingAlbumId){const i=indexForAlbumId(playingAlbumId);if(i>=0)return i}
    if(catalogueSource==='spotify'&&nowAlbumTitle){
        const norm=v=>String(v||'').trim().toLocaleLowerCase();
        return albums.findIndex(album=>album?.[13]==='spotify'&&norm(album[0])===norm(nowAlbumTitle)&&(!nowAlbumArtist||norm(album[1])===norm(nowAlbumArtist)));
    }
    return -1;
}
function isPlayingCoverPinned(){
    if(!hasPlaybackAlbum()||frontPreview.hidden||!frontPreviewAlbum)return false;
    const i=playingCarouselIndex(),current=i>=0?albums[i]:null;
    // Catalogue refreshes and reordering replace album-array objects.
    // Matching the stable album ID prevents a temporary disappearance of
    // the currently playing cover just because its object was rebuilt.
    return !!current&&(frontPreviewAlbum===current||
        (frontPreviewAlbum[6]!=null&&current[6]!=null&&
        String(frontPreviewAlbum[6])===String(current[6])));
}
async function ensurePlayingCover(){if(demoActive||fastNavigator.visible())return;
    syncExternalShelf();
    const request=++pinnedRequest,id=playingAlbumId,generation=catalogueGeneration;
    frontPreview.dataset.pinned=String(isPlayingCoverPinned());
    if(!KEEP_PLAYING_OPEN||!hasPlaybackAlbum())return;
    try{
        let index=playingCarouselIndex();
        if(index<0&&id)index=await locateAlbum(id,false);
        if(request===pinnedRequest&&generation===catalogueGeneration&&KEEP_PLAYING_OPEN&&hasPlaybackAlbum()&&index>=0)openFrontPreview(albums[index],index);
    }catch(_){/* A later playback update can retry when the catalogue is available. */}
}
function completeFrontPreviewClose(suppressReopen){
    invalidateFrontCaseWidth();cancelFrontPress();clearTimeout(frontTimer);frontTimer=0;
    frontPreviewIndex=-1;frontPreviewAlbum=null;frontPreview.hidden=true;
    frontPreview.dataset.visible='false';frontPreview.setAttribute('aria-hidden','true');
    if(boundedShelf())target=shelfPosition(target);
    if(!hasPlaybackAlbum())updateMeta(true);
    if(!suppressReopen&&KEEP_PLAYING_OPEN&&hasPlaybackAlbum()&&playingCarouselIndex()>=0)
        Promise.resolve().then(()=>{if(frontPreview.hidden)ensurePlayingCover()});
}
function closeFrontPreview(suppressReopen=false,animate=false){
    if(isPlayingCoverPinned()&&!suppressReopen)return Promise.resolve(false);
    if(frontPreview.hidden)return Promise.resolve(true);
    if(!animate||window.matchMedia?.('(prefers-reduced-motion: reduce)').matches){
        finishCoverOpening();completeFrontPreviewClose(suppressReopen);syncShelfDom();
        return Promise.resolve(true);
    }
    if(coverOpening?.closing)return coverOpening.promise;
    const from=coverOpening?coverOpeningProgress():1;
    finishCoverOpening();cancelFrontPress();clearTimeout(frontTimer);frontTimer=0;
    let resolve;
    const promise=new Promise(done=>{resolve=done});
    coverOpening={start:performance.now(),from,closing:true,suppressReopen,resolve,promise};
    frontPreview.dataset.opening='true';syncShelfDom();schedule();
    return promise;
}
function openFrontPreview(album,index,animate=false){
    if(!album)return;
    if(coverOpening?.closing)finishCoverOpening();
    const sameAlbum=frontPreviewAlbum===album||(album[6]!=null&&frontPreviewAlbum?.[6]!=null&&String(frontPreviewAlbum[6])===String(album[6]));
    if(frontPreview.hidden||!sameAlbum)
        coverOpening=animate&&!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches?{start:performance.now()}:null;
    frontPreview.dataset.opening=String(!!coverOpening);
    invalidateFrontCaseWidth();clearTimeout(frontTimer);
    frontPreviewIndex=index;frontPreviewAlbum=album;prefetchCoverWindow(index);
    frontArt.style.background=album[2];frontPreview.hidden=false;frontPreview.dataset.visible='true';
    frontPreview.setAttribute('aria-hidden','false');frontPreview.dataset.pinned=String(isPlayingCoverPinned());
    updateFrontPlaybackButton();syncShelfDom();if(coverOpening)schedule();resumeFrontTimeout(true);if(!hasPlaybackAlbum())updateMeta(true);
}
function updateFrontPlaybackButton(){
    const current=isPlayingCoverPinned(),label=current?(playing?'Pause player':'Resume player'):'Play album';
    if(frontPlay.getAttribute('aria-label')===label)return;
    frontPlay.setAttribute('aria-label',label);frontPlay.title=label;
    frontPlay.innerHTML='<span aria-hidden="true">'+(current&&playing?'❚❚':'▶')+'</span>';
}
frontPlay.onclick=async event=>{event.stopPropagation();const album=frontPreviewAlbum;if(!album)return;try{if(isPlayingCoverPinned())await togglePlayback();else{await loadAlbum(album);closeFrontPreview()}}catch(_){setConnection('Could not play album',false);scheduleReconnect()}};
// Dismiss from the exposed shelf without opening or playing the spine underneath.
root.addEventListener('pointerdown',event=>{
    if(frontPreview.hidden||isPlayingCoverPinned()||event.button!==0)return;
    // Do not consume a spine's pointerdown: that prevented an explicit spine
    // click from opening its cover when a different preview was visible.
    // Scrolling leaves any open case visible; only its timeout or a new
    // explicit spine selection replaces a manual preview.
    if(event.target!==frontPreview)return;
    event.preventDefault();event.stopPropagation();
    cancelLongPress();followingNowPlaying=false;closeFrontPreview(false,true);
},true);
// Tap to close, drag to browse, or hold for the album menu.
const frontCaseElement=frontPreview.querySelector('.bf-front-case');
/* Browser text selection is never an intended gesture on an album spine or
   open jewel case. Keep this scoped to the CD surfaces, not form controls or
   information popups; leave pointer/click events to Carousel's handlers. */
for(const surface of [stage,frontCaseElement])
    surface.addEventListener('selectstart',event=>event.preventDefault());

let frontPress=null,frontPressTimer=0;
function cancelFrontPress(){clearTimeout(frontPressTimer);frontPressTimer=0;frontPress=null}
function dismissFrontPreview(){
    if(isPlayingCoverPinned())return;
    pinnedRequest++;followingNowPlaying=false;cancelFollowAnimation();
    void closeFrontPreview(false,true);
}
const previewPopupOverlays=['.bf-settings-overlay','.bf-search-overlay','.bf-track-overlay','.bf-album-menu','.bf-order-menu','.bf-discovery-menu'].map(selector=>root.querySelector(selector));
const previewQueuePopup=root.querySelector('.bf-queue-drawer');
function previewHasPopup(){return previewPopupOverlays.some(element=>element&&!element.hidden)||previewQueuePopup.classList.contains('is-open')}
function syncFrontTimeoutPause(){
    if(frontPreview.hidden||isPlayingCoverPinned()||FRONT_TIMEOUT_MS<=0){clearTimeout(frontTimer);frontTimer=0;frontTimeoutDeadline=0;frontTimeoutRemaining=0;frontTimeoutSuspended=false;return}
    if(previewHasPopup()){
        if(frontTimeoutDeadline>0)frontTimeoutRemaining=Math.max(0,frontTimeoutDeadline-performance.now());
        clearTimeout(frontTimer);frontTimer=0;frontTimeoutDeadline=0;frontTimeoutSuspended=true;return;
    }
    if(frontTimer)return;
    frontTimeoutSuspended=false;frontTimeoutDeadline=performance.now()+frontTimeoutRemaining;
    frontTimer=setTimeout(async()=>{
        frontTimer=0;frontTimeoutDeadline=0;frontTimeoutRemaining=0;
        if(previewHasPopup()||isPlayingCoverPinned())return;
        const wasNonPlayingPreview=hasPlaybackAlbum()&&playingCarouselIndex()>=0;
        const closed=await closeFrontPreview(true,true);
        if(closed&&wasNonPlayingPreview)returnToPlayingAlbum(true);
    },frontTimeoutRemaining);
}
function resumeFrontTimeout(reset=false){if(!reset&&previewHasPopup()&&(frontTimeoutSuspended||frontTimeoutDeadline>0)){syncFrontTimeoutPause();return}clearTimeout(frontTimer);frontTimer=0;frontTimeoutDeadline=0;frontTimeoutRemaining=FRONT_TIMEOUT_MS;syncFrontTimeoutPause()}
const previewPopupObserver=typeof MutationObserver==='undefined'?null:new MutationObserver(syncFrontTimeoutPause);
for(const popup of [...previewPopupOverlays,previewQueuePopup])if(popup)previewPopupObserver?.observe(popup,{attributes:true,attributeFilter:['hidden','class','aria-hidden']});

frontPreview.addEventListener('pointerdown',event=>{
    if(randomAnimating||frontPress||event.button!==0||!event.target.closest('.bf-front-case')||event.target.closest('button')||!frontPreviewAlbum)return;
    cancelFrontPress();clearTimeout(frontTimer);frontTimer=0;
    const press={id:event.pointerId,x:event.clientX,y:event.clientY,album:frontPreviewAlbum,cancelled:false,long:false,scrolling:false};
    frontPress=press;
    event.target.closest('.bf-front-case').setPointerCapture(event.pointerId);
    frontPressTimer=setTimeout(()=>{
        frontPressTimer=0;
        if(frontPress!==press||press.cancelled||frontPreview.hidden)return;
        press.long=true;openAlbumMenu(press.album,{clientX:press.x,clientY:press.y});
    },550);
});
frontPreview.addEventListener('pointermove',event=>{
    const press=frontPress;
    if(!press||event.pointerId!==press.id||press.long||(press.cancelled&&!press.scrolling))return;
    const dx=event.clientX-press.x,dy=event.clientY-press.y;
    if(Math.hypot(dx,dy)>10){
        press.cancelled=true;
        clearTimeout(frontPressTimer);frontPressTimer=0;
    }
    // Horizontal movement is the same shelf drag as the spines. Do not close
    // the preview mid-gesture: doing so would drop pointer capture.
    if(!press.scrolling&&Math.abs(dx)>10&&Math.abs(dx)>=Math.abs(dy)){
        press.scrolling=true;
        beginShelfDrag({clientX:press.x,pointerId:press.id},null,null);
    }
    if(press.scrolling)moveShelfDrag(event,false);
});
frontPreview.addEventListener('pointerup',event=>{
    const press=frontPress;
    if(!press||event.pointerId!==press.id)return;
    cancelFrontPress();
    if(press.scrolling){
        finishShelfDrag(false);
        // Swiping the enlarged cover only moves the shelf. Both playing and
        // manually selected cases remain open until their normal transition.
    }
    else if(!press.cancelled&&!press.long&&frontPreviewAlbum===press.album){
        dismissFrontPreview();return;
    }
    resumeFrontTimeout();
});
function cancelFrontGesture(event){
    if(!frontPress||event.pointerId!==frontPress.id)return;
    const wasScrolling=frontPress.scrolling;
    cancelFrontPress();
    if(wasScrolling)finishShelfDrag(true);
    resumeFrontTimeout();
}
frontPreview.addEventListener('pointercancel',cancelFrontGesture);
frontPreview.addEventListener('lostpointercapture',cancelFrontGesture);
// The album menu is the keyboard/context-menu equivalent of long-press.
// Enter/Space dismiss the focused cover; its Play button keeps its own action.
frontCaseElement.addEventListener('contextmenu',event=>{
    if(frontPreview.hidden||!frontPreviewAlbum||event.target.closest('button'))return;
    event.preventDefault();
    openAlbumMenu(frontPreviewAlbum,{clientX:event.clientX,clientY:event.clientY});
});
frontCaseElement.addEventListener('keydown',event=>{
    if((event.key==='Enter'||event.key===' ')&&!event.target?.closest('button')){
        if(frontPreview.hidden)return;
        event.preventDefault();dismissFrontPreview();return;
    }
    if(event.key!=='ContextMenu'&&!(event.key==='F10'&&event.shiftKey))return;
    if(frontPreview.hidden||!frontPreviewAlbum)return;
    event.preventDefault();
    openAlbumMenu(frontPreviewAlbum,{clientX:window.innerWidth/2,clientY:window.innerHeight/2});
});
let lastHoverProbeAt=-Infinity,discoveryHoverSuspended=false;
function updateHoveredAlbumFromPoint(force=false){
    // A stationary mouse must not override a discovery-selected jewel case.
    // Resume hover only after a NEW, deliberate shelf pointer movement.
    // Hit testing can force layout. During animation, sample hover at ~30 Hz
    // rather than on every frame; pointer movement always updates immediately.
    const now=performance.now();
    if(discoveryHoverSuspended)return;
    if(!force&&now-lastHoverProbeAt<32)return;
    lastHoverProbeAt=now;
    if(lastPointerClientX<0&&hoveredAlbumIndex===-1)return;
    let index=-1;
    if(lastPointerClientX>=0){
        const hit=document.elementFromPoint(lastPointerClientX,lastPointerClientY);
        const element=hit?.closest?.('.bf-album');
        if(element&&stage.contains(element))index=Number(element.dataset.index);
        else if(hit?.closest?.('.bf-front-case')&&!frontPreview.hidden)index=frontPreviewIndex;
        else if(hit===frontPreview){
            const node=nodes.find(({el})=>{
                const rect=el.getBoundingClientRect();
                return lastPointerClientX>=rect.left&&lastPointerClientX<rect.right&&lastPointerClientY>=rect.top&&lastPointerClientY<rect.bottom;
            });
            if(node)index=node.index;
        }
    }
    if(!Number.isInteger(index))index=-1;
    if(index!==hoveredAlbumIndex){hoveredAlbumIndex=index;updateMeta(true)}
}
function updateShelfWindow(){if(selectedIndex()!==renderedWindowAnchor||shelfWindowCount()!==renderedWindowCount)renderAlbums()}
function scheduleShelfDom(){if(!shelfDomFrame)shelfDomFrame=requestAnimationFrame(syncShelfDom)}
window.addEventListener('resize',()=>{invalidateFrontCaseWidth();scheduleShelfDom()});new ResizeObserver(()=>{invalidateFrontCaseWidth();scheduleShelfDom()}).observe(measuredFrontCase);root.addEventListener('pointermove',scheduleShelfDom,{capture:true,passive:true});root.addEventListener('pointerup',scheduleShelfDom,{capture:true});root.addEventListener('wheel',scheduleShelfDom,{capture:true,passive:true});document.addEventListener('keydown',scheduleShelfDom,{capture:true});setTimeout(scheduleShelfDom,0);
async function ensurePositionIndex(){if(albumPositionById.size)return albumPositionById;if(positionIndexPromise)return positionIndexPromise;const generation=catalogueGeneration;positionIndexPromise=buildAlbumPositionIndex(rpc,totalAlbums,generation,()=>catalogueGeneration,PAGE_SIZE).then(index=>{if(index&&generation===catalogueGeneration)albumPositionById=index;return index}).finally(()=>{if(generation===catalogueGeneration)positionIndexPromise=null});return positionIndexPromise}
async function loadRuntimeConfig(){try{const r=await fetch('/api/config',{cache:'no-store'});if(!r.ok)throw 0;const c=await r.json(),pos=(v,f)=>Number(v)>0?Number(v):f,non=(v,f)=>Number(v)>=0?Number(v):f;artworkNamespace=encodeURIComponent(c.lms_url||'');PAGE_SIZE=pos(c.batch_size,PAGE_SIZE);IDLE_RETURN_MS=non(c.idle_return_ms,IDLE_RETURN_MS);RECONNECT_MAX_MS=pos(c.reconnect_max_ms,RECONNECT_MAX_MS);RANDOM_SCROLL_MAX_MS=pos(c.random_scroll_max_ms,RANDOM_SCROLL_MAX_MS);SEARCH_LIMIT=pos(c.search_limit,SEARCH_LIMIT)}catch(_){}const s=window.__lyrionCarouselSettings||{};setCatalogueVisibility(s.catalogueCodes);setShelfVariety(s.shelfVariety,false);stage.classList.add('bf-shelf-active');COVER_SIZE=[128,256,384,512,768,1024].includes(Number(s.coverSize))?Number(s.coverSize):512;DISPLAY_ALBUM_COUNT=Math.max(10,Math.min(60,Number(s.displayCount)||30));restoreSourceOrders();if(Number.isFinite(Number(s.idle)))IDLE_RETURN_MS=Number(s.idle);if(Number.isFinite(Number(s.sourceBrowseTimeout))&&Number(s.sourceBrowseTimeout)>=0)MANUAL_SOURCE_IDLE_MS=Number(s.sourceBrowseTimeout);if(['none','notify','preview'].includes(s.newAlbumAction))newAlbumAction=s.newAlbumAction;if(Number.isFinite(Number(s.frontTimeout)))FRONT_TIMEOUT_MS=Math.max(0,Number(s.frontTimeout)||0);if(Number(s.random)>0)RANDOM_SCROLL_MAX_MS=Number(s.random);if(Number.isFinite(Number(s.menuTimeout)))MENU_TIMEOUT_MS=Math.max(0,Number(s.menuTimeout))}
function applySetting(name,value){if(name==='newAlbumAction'){if(['none','notify','preview'].includes(value))newAlbumAction=value}else if(name==='shelfVariety'){setShelfVariety(value)}else if(name==='catalogueCodes'){setCatalogueVisibility(value)}else if(name==='coverSize'){COVER_SIZE=[128,256,384,512,768,1024].includes(Number(value))?Number(value):512;for(const album of albums){if(!album?.[8])continue;album[8]=album[8].replace(/size=\d+/, 'size='+COVER_SIZE);album[2]=`url("${album[8]}") center / contain no-repeat`;}if(frontPreviewAlbum)frontArt.style.background=frontPreviewAlbum[2];renderAlbums();draw()}else if(name==='displayCount'){DISPLAY_ALBUM_COUNT=Math.max(10,Math.min(60,Number(value)||30));renderAlbums();draw()}else if(name==='frontTimeout'){FRONT_TIMEOUT_MS=Math.max(0,Number(value)||0);if(!frontPreview.hidden){resumeFrontTimeout(true)}}else if(name==='idle'){IDLE_RETURN_MS=Math.max(0,Number(value)||0);armIdleReturn()}else if(name==='sourceBrowseTimeout'){const ms=Number(value);if(Number.isSafeInteger(ms)&&ms>=0){MANUAL_SOURCE_IDLE_MS=ms;if(sourceBrowseHeld()){if(ms)armSourceBrowseHold();else{clearSourceBrowseHold();void followPlayingSource()}}}}else if(name==='menuTimeout'){MENU_TIMEOUT_MS=Math.max(0,Number(value)||0);if(typeof albumMenu!=='undefined'&&!albumMenu.hidden){clearTimeout(menuIdleTimer);menuIdleTimer=MENU_TIMEOUT_MS>0?setTimeout(closeAlbumMenu,MENU_TIMEOUT_MS):0}}else if(name==='random'){const n=Number(value);if(n>0)RANDOM_SCROLL_MAX_MS=n}}
window.addEventListener('lyrion-carousel-setting',e=>applySetting(e.detail?.name,e.detail?.value));
window.addEventListener('lyrion-carousel-genres-change',event=>{
    disabledGenres=new Set(Array.isArray(event.detail?.disabled)?event.detail.disabled:[]);
    if(appStarted&&liveCatalogue){
        genreRefreshPending=true;
        if(!orderBusy){genreRefreshPending=false;setDisplayOrder(orderMode).catch(error=>setConnection(error.message||'Could not filter genres',false))}
    }
});
window.addEventListener('lyrion-carousel-lms-change',event=>{
    spottyAvailable=null;updateSourceButtons();
    resetRpcSession();connectionGeneration++;catalogueGeneration++;pinnedRequest++;
    artworkNamespace=encodeURIComponent(event.detail?.lmsUrl||'');
    clearSourceBrowseHold();clearTimeout(newAlbumToastTimer);newAlbumToast.hidden=true;observedLibraryRevision=null;cometd.resetLibraryState();cometd.stop();sourceFollowAttempt='';sourceFollowAttemptAt=-Infinity;preparedCatalogueCount=preparedCatalogueCreated=preparedCatalogueRevision=null;resetReconnect();clearInterval(progressTimer);clearTimeout(idleTimer);
    cancelFollowAnimation();playing=false;paused=false;playingAlbumId=null;closeFrontPreview();
    closeSearch();closeAlbumMenu();closeTrackList();
    connecting=false;playerId='';liveCatalogue=false;orderBusy=false;randomAnimating=false;randomAnimationDuration=0;randomPlay.classList.remove('is-busy');
    albumPositionById=new Map();positionIndexPromise=null;prefetchedWindowPage=-1;
    clearSpineMetadata();
    if(appStarted){setConnection('Connecting to Lyrion Music Server…',false);connectLyrion()}
});
window.addEventListener('lyrion-carousel-cache-cleared',()=>{
    artworkNamespace=artworkNamespace.split('&cache=')[0]+'&cache='+Date.now();
    clearSpineMetadata();handleLibraryEvent();
});
function scheduleReconnect(){if(reconnectTimer)return;const delay=reconnectDelay;setConnection('Reconnecting to Lyrion Music Server in '+Math.ceil(delay/1000)+'s…',false);reconnectTimer=setTimeout(()=>{reconnectTimer=0;connectLyrion()},delay);reconnectDelay=Math.min(reconnectDelay*2,RECONNECT_MAX_MS)}function resetReconnect(){clearTimeout(reconnectTimer);reconnectTimer=0;reconnectDelay=1000}
function storeBatch(batchNumber,result,render=true){const normal=modulo(batchNumber,batchCount()),start=normal*PAGE_SIZE,batch=(result.albums_loop||[]).map(mapLyrionAlbum);batch.forEach((a,o)=>{const index=catalogueSlot(start+o);if(index<albums.length){albums[index]=a;if(a?.[6]!=null)albumIndexCache.set(String(a[6]),index);indexAlbumLetter(a,index)}});rebuildShelfGeometry();loadedBatches.add(normal);if(render){renderAlbums();draw()}return batch}
async function fetchBatch(batchNumber,render=true){if(!liveCatalogue||!totalAlbums)return[];const normal=modulo(batchNumber,batchCount());if(loadedBatches.has(normal)){const start=normal*PAGE_SIZE;return albums.slice(catalogueSlot(start),Math.min(catalogueSlot(start+PAGE_SIZE),totalAlbums)).filter(album=>album?.[13]!=='external')}if(loadingBatches.has(normal))return loadingBatches.get(normal);const generation=catalogueGeneration,promise=(async()=>{const start=normal*PAGE_SIZE,result=await rpc('0',['albums',start,PAGE_SIZE,'sort:artistalbum','tags:ajlysgiq']);if(generation!==catalogueGeneration)return[];return storeBatch(normal,result,render)})().finally(()=>{if(loadingBatches.get(normal)===promise)loadingBatches.delete(normal)});loadingBatches.set(normal,promise);return promise}
function prefetchAround(index){if(!liveCatalogue||!totalAlbums)return;const realIndex=modulo(index,totalAlbums),b=Math.floor((realIndex-(externalShelfPosition>=0&&realIndex>externalShelfPosition?1:0))/PAGE_SIZE);if(b===prefetchedWindowPage)return;prefetchedWindowPage=b;[-1,0,1].forEach(o=>fetchBatch(b+o).catch(()=>{if(prefetchedWindowPage===b)prefetchedWindowPage=-1}))}async function locateAlbum(id,render=true){const found=indexForAlbumId(id);if(found>=0)return found;await ensurePositionIndex();if(externalShelfPosition>=0){const position=albumPositionById.get(String(id));if(!Number.isFinite(position))return -1;await fetchBatch(Math.floor(position/PAGE_SIZE),render);return indexForAlbumId(id)}return locateIndexedAlbum(id,albums,albumPositionById,PAGE_SIZE,b=>fetchBatch(b,render))}
async function loadInitialCatalogue(){
    if(root.classList.contains('is-starting'))setConnection('Loading albums from Lyrion Music Server…',true);
    const connection=connectionGeneration;
    const result=await rpc('0',['albums',0,PAGE_SIZE,'sort:artistalbum','tags:ajlysgiq']);
    if(connection!==connectionGeneration)return;
    const first=(result.albums_loop||[]).map(mapLyrionAlbum);
    libraryAlbumCount=Number(result.count)||first.length;
    totalAlbums=libraryAlbumCount;
    if(!totalAlbums)throw Error('No albums');
    albums=new Array(totalAlbums);first.forEach((a,i)=>albums[i]=a);rebuildAlbumIndex();
    loadedBatches=new Set([0]);loadingBatches=new Map();catalogueGeneration++;
    orderBusy=false;albumPositionById=new Map();positionIndexPromise=null;prefetchedWindowPage=-1;
    liveCatalogue=true;root.dataset.catalogueSource=result.__lyrionCache?'cache':'live';
    await setDisplayOrder(desiredOrderMode);
    lastSelected=-1;
}
async function refreshCatalogue({invalidate=true}={}){
    // Explicit/manual refreshes can invalidate the snapshot. An observed LMS
    // scan has already been reconciled by Carousel's own server and must use
    // that freshly prepared snapshot instead of scanning LMS twice.
    if(invalidate){
        const response=await fetch('/api/catalogue/invalidate',{method:'POST',headers:{'X-Lyrion-Request':'1'}});
        if(!response.ok)throw Error('Could not invalidate the catalogue snapshot');
    }
    const connection=connectionGeneration,anchor=albums[selectedIndex()]?.[6];
    const previousOrder=albums.filter(Boolean).map(album=>String(album[6]));
    cancelFollowAnimation();
    await loadInitialCatalogue();
    if(connection!==connectionGeneration)return;
    if(orderMode==='random'){
        const ranks=new Map(previousOrder.map((id,index)=>[id,index]));
        albums.sort((a,b)=>(ranks.get(String(a[6]))??Infinity)-(ranks.get(String(b[6]))??Infinity));rebuildAlbumIndex();
    }
    const index=indexForAlbumId(anchor);
    position=target=index>=0?index:modulo(Math.round(position),totalAlbums);
    hoveredAlbumIndex=-1;lastSelected=-1;renderAlbums();draw();ensurePlayingCover();
    setConnection(albumCountLabel()+' · library updated',true);
}
const externalArt=root.querySelector('.bf-external-art');
let externalArtworkKey='',externalArtworkTrack='',externalArtworkCandidates=[],externalArtworkIndex=0,externalShelfAlbum=null,externalStationKey='',externalStationArtwork='',externalDisplayedArtwork='',externalArtworkAttemptAt=0,externalLatestStatus=null,externalLatestTrack=null;
const stationArtworkCache=new Map();
const EXTERNAL_ALBUM_ID='__external-now-playing__';
function externalArtworkPath(value){
    if(typeof value!=='string')return '';
    if(value.startsWith('/imageproxy/'))return value;
    return /^https?:\/\//i.test(value)?'/imageproxy/'+encodeURIComponent(value)+'/image.jpg':'';
}
function externalCaseUrl(path){return path?'/api/spotty-art?path='+encodeURIComponent(path)+'&size='+COVER_SIZE+'&case=realistic-v1':'';}
function lookupStationArtwork(status,track,key,station){
    const expectedPlayer=playerId;
    if(!expectedPlayer||!station||stationArtworkCache.has(key))return;
    stationArtworkCache.set(key,'');
    while(stationArtworkCache.size>32)stationArtworkCache.delete(stationArtworkCache.keys().next().value);
    void (async()=>{
        const normalize=value=>String(value||'').replace(/\s*\([^)]*\)\s*$/,'').trim().toLocaleLowerCase();
        let path='';
        for(let offset=0;offset<1000;offset+=100){
            const result=await rpc(expectedPlayer,['favorites','items',offset,100,'want_url:1']);
            const items=result.loop_loop||[],match=items.find(item=>normalize(item.name)===normalize(station));
            path=externalArtworkPath(match?.image||match?.icon);
            if(path||items.length<100||offset+items.length>=Number(result.count))break;
        }
        stationArtworkCache.set(key,path);
        if(path&&externalStationKey===key&&playingSource==='external'&&hasPlaybackAlbum()&&playerId===expectedPlayer){
            externalStationArtwork=path;updateExternalArtwork(externalLatestStatus,externalLatestTrack);syncExternalShelf();draw();
        }
    })().catch(()=>{stationArtworkCache.delete(key);});
}
function updateExternalArtwork(status,track){
    if(!track)return;
    externalLatestStatus=status;externalLatestTrack=track;
    const remote=status.remoteMeta||{};
    const station=track.remote_title||remote.remote_title||'';
    const keyForStation=connectionGeneration+'|'+playerId+'|'+station;
    if(station&&keyForStation!==externalStationKey){
        externalStationKey=keyForStation;externalStationArtwork=stationArtworkCache.get(keyForStation)||'';
        externalDisplayedArtwork='';externalArtworkKey='';
    }
    const icon=externalArtworkPath(track.icon||remote.icon||status.icon);
    if(icon)externalStationArtwork=icon;
    lookupStationArtwork(status,track,externalStationKey,station);
    const candidates=[track.artwork_url,remote.artwork_url,status.artwork_url,externalStationArtwork];
    const paths=[...new Set(candidates.map(externalArtworkPath).filter(Boolean))];
    if(!paths.length&&candidates.every(value=>value===undefined)&&(!track.title||track.title===externalArtworkTrack))return;
    externalArtworkTrack=track.title||remote.title||'';
    externalArt.alt=String(track.album||remote.album||track.remote_title||remote.remote_title||'Radio artwork').trim();
    const revision=String(track.modificationTime||remote.modificationTime||[track.title||remote.title,track.artist||remote.artist].join('|')).slice(0,256);
    const key=JSON.stringify([paths,revision]);
    if(key===externalArtworkKey&&(externalArtworkIndex<externalArtworkCandidates.length||Date.now()-externalArtworkAttemptAt<30000))return;
    externalArtworkKey=key;externalArtworkIndex=0;externalArtworkAttemptAt=Date.now();
    if(externalStationArtwork&&!externalDisplayedArtwork)externalDisplayedArtwork=externalCaseUrl(externalStationArtwork);
    externalArtworkCandidates=paths.map(path=>externalCaseUrl(path)+(path===externalStationArtwork?'':'&revision='+encodeURIComponent(revision)));
    if(externalArtworkCandidates.length)externalArt.src=externalArtworkCandidates[0];
    else externalArt.removeAttribute('src');
}
function syncExternalShelf(){
    const active=hasPlaybackAlbum()&&playingSource==='external';
    let index=albums.findIndex(album=>album?.[6]===EXTERNAL_ALBUM_ID);
    if(!active){
        if(index>=0){
            if(frontPreviewAlbum?.[6]===EXTERNAL_ALBUM_ID)closeFrontPreview(true);
            albums.splice(index,1);totalAlbums=albums.length;
            if(position>index)position--;if(target>index)target--;
            hoveredAlbumIndex=-1;lastSelected=-1;rebuildAlbumIndex();
        }
        externalShelfAlbum=null;return;
    }
    if(!externalShelfAlbum)externalShelfAlbum=['Radio','','','transparent','0','0deg',EXTERNAL_ALBUM_ID,true,'','','','',undefined,'external'];
    externalShelfAlbum[0]=nowAlbumTitle.trim()||'Radio';externalShelfAlbum[1]=nowAlbumArtist;
    externalShelfAlbum[8]=externalDisplayedArtwork;
    externalShelfAlbum[2]=externalShelfAlbum[8]?`url("${externalShelfAlbum[8]}") center / contain no-repeat`:'url("assets/jewel-case-realistic-v1.png") center / contain no-repeat';
    if(index<0){index=Math.floor(albums.length/2);albums=albums.slice();albums.splice(index,0,externalShelfAlbum);if(position>=index)position++;if(target>=index)target++;totalAlbums=albums.length;rebuildAlbumIndex();}
    else albums[index]=externalShelfAlbum;
    playingAlbumId=EXTERNAL_ALBUM_ID;
    if(frontPreviewAlbum?.[6]===EXTERNAL_ALBUM_ID)frontArt.style.background=externalShelfAlbum[2];
}
externalArt.onload=()=>{externalDisplayedArtwork=externalArtworkCandidates[externalArtworkIndex]||externalDisplayedArtwork;syncExternalShelf();if(hasPlaybackAlbum()&&playingSource==='external'){if(frontPreview.hidden||isPlayingCoverPinned())ensurePlayingCover();draw();}};
externalArt.onerror=()=>{
    if(++externalArtworkIndex<externalArtworkCandidates.length)externalArt.src=externalArtworkCandidates[externalArtworkIndex];
    else if(externalStationArtwork)externalDisplayedArtwork=externalCaseUrl(externalStationArtwork);
    syncExternalShelf();draw();
};
let sourceProbePending=false,sourceProbeAt=-Infinity;
function probeAmbiguousRemoteSource(){
    // CometD may deliver playerstatus before all track tags have arrived.
    // Promptly request one full URL-bearing status, throttled if LMS still
    // cannot identify the source. A separate 20s poll covers missed events.
    const now=performance.now();
    if(!playerId||sourceProbePending||now-sourceProbeAt<5000)return;
    sourceProbeAt=now;sourceProbePending=true;
    void Promise.resolve().then(refreshStatus).finally(()=>{sourceProbePending=false});
}
function playbackSourceForTrack(track,result){
    const meta=result.remoteMeta||{};
    const isRemote=value=>value===true||value===1||value==='1';
    // The remote bit is the LMS playback classification, not a URL scheme.
    // CometD can omit it on partial updates, so inspect all available scopes.
    const remote=isRemote(result.remote)||isRemote(track.remote)||isRemote(meta.remote);
    const ids=[track.url,track.uri,track.extid,track.ext_id,meta.url,meta.uri,meta.extid,meta.ext_id]
        .filter(value=>typeof value==='string'&&value.trim()).map(value=>value.trim());
    // Spotify is remote too: always identify it before the virtual-CD path.
    if(ids.some(value=>/^spotify:/i.test(value)||/^https?:\/\/open\.spotify\.com\//i.test(value)))return 'spotify';
    const streamUris=[track.url,track.uri,meta.url,meta.uri]
        .filter(value=>typeof value==='string'&&value.trim()).map(value=>value.trim());
    const localFile=streamUris.some(value=>/^file:/i.test(value));
    // An explicit local album or file identifies the library when the
    // playback status does not say remote. In particular, a partial event
    // may omit result.remote entirely.
    if(!remote&&(track.album_id||meta.album_id||localFile))return 'library';
    if(remote){
        // A concrete non-local URL/URI provides positive evidence that a
        // remote:1 item isn't an unidentified Spotify update. This supports
        // BBC Sounds, HTTP radio and future plugin protocols automatically.
        if(streamUris.some(value=>!/^file:/i.test(value)))return 'external';
        if(track.remote_title||track.icon||meta.remote_title||meta.icon)return 'external';
        // remote:1 alone is ambiguous: Spotify may omit its URI in CometD.
        // Keep the previous confirmed source and probe the full LMS status.
        return 'unknown';
    }
    return streamUris.some(value=>!/^file:/i.test(value))?'external':'unknown';
}
function spotifyPlayingIndex(track,result){
    if(catalogueSource!=='spotify')return -1;
    const remote=result?.remoteMeta||{},artwork=track?.artwork_url||remote.artwork_url||'',albumName=track?.album||remote.album||'',artist=track?.albumartist||track?.artist||remote.artist||'';
    if(artwork){const i=albums.findIndex(a=>a?.[13]==='spotify'&&a?.[8]&&decodeURIComponent(a[8]).includes(artwork));if(i>=0)return i}
    const norm=v=>String(v||'').trim().toLocaleLowerCase();
    return albums.findIndex(a=>a?.[13]==='spotify'&&norm(a[0])===norm(albumName)&&(!artist||norm(a[1])===norm(artist)));
}
function setPlayerPower(value){playerPower=value===1||value==='1'||value===true?true:value===0||value==='0'||value===false?false:null;powerButton.dataset.power=playerPower===null?'unknown':playerPower?'on':'off';root.dataset.playerPower=powerButton.dataset.power;powerButton.setAttribute('aria-pressed',String(playerPower===true));const label=playerPower===null?'Player power unavailable':playerPower?'Turn selected player off':'Turn selected player on';powerButton.setAttribute('aria-label',label);powerButton.title=label;updateBusyState()}
async function togglePlayerPower(){if(!playerId||powerPending||playerPower===null)return;const selected=playerId,target=playerPower?0:1;powerPending=true;updateBusyState();try{await rpc(selected,['power',target]);if(selected===playerId){setPlayerPower(target);await refreshStatus()}}catch(_){if(selected===playerId){setConnection('Could not change player power',false);await refreshStatus()}}finally{powerPending=false;updateBusyState()}}
function applyStatus(result){if(!result)return;updateQueuePosition(result);if(Object.prototype.hasOwnProperty.call(result,'power'))setPlayerPower(result.power);const previousAlbum=playingAlbumId,wasActive=hasPlaybackAlbum();if(result.mode!==undefined){playing=result.mode==='play';paused=result.mode==='pause'}const currentIndex=Math.max(0,Number(result.playlist_cur_index)||0),track=result.playlist_loop?.find(item=>Number(item['playlist index']??item.playlist_index)===currentIndex)||result.playlist_loop?.[currentIndex]||result.playlist_loop?.[0];if(track){const remote=result.remoteMeta||{};const detectedSource=playbackSourceForTrack(track,result);if(detectedSource!=='unknown'||!hasPlaybackAlbum())playingSource=detectedSource;else if([result.remote,track.remote,remote.remote].some(value=>value===true||value===1||value==='1'))probeAmbiguousRemoteSource();const spotifyIndex=playingSource==='spotify'?spotifyPlayingIndex(track,result):-1;playingAlbumId=playingSource==='external'?null:track.album_id||remote.album_id||(spotifyIndex>=0?albums[spotifyIndex][6]:null)||(hasPlaybackAlbum()&&previousAlbum&&(!track.album||track.album===nowAlbumTitle)&&(!track.title||track.title===nowTrackTitle)?previousAlbum:null);nowAlbumTitle=track.album||remote.album||track.remote_title||result.current_title||track.title||'';nowAlbumArtist=track.albumartist||track.artist||remote.artist||track.remote_artist||'';nowTrackTitle=track.title||remote.title||track.remote_title||result.current_title||'';nowTrackArtist=track.trackartist||track.artist||remote.trackartist||remote.artist||track.remote_artist||'';nowTrackNumber=track.tracknum||'';playbackSeconds=Number(result.time)||0;trackDuration=Number(track.duration||result.duration)||0;statusUpdatedAt=performance.now();if(playingSource==='external')updateExternalArtwork(result,track)}else if(!hasPlaybackAlbum()){playingSource='unknown';playingAlbumId=null;nowAlbumTitle=nowAlbumArtist='';nowTrackTitle=nowTrackArtist=nowTrackNumber='';playbackSeconds=trackDuration=0}syncExternalShelf();setConnection(albumCountLabel(),true);updateMeta(true);if(result.playlist_cur_index!==undefined)updateQueueCurrent(Number(result.playlist_cur_index));if(wasActive&&!hasPlaybackAlbum()&&frontPreviewAlbum&&String(frontPreviewAlbum[6])===String(previousAlbum)){pinnedRequest++;closeFrontPreview()}if(connecting)return;if(hasPlaybackAlbum()&&playingSource!==catalogueSource&&['library','spotify'].includes(playingSource)){void followPlayingSource();return}if(KEEP_PLAYING_OPEN&&(wasActive!==hasPlaybackAlbum()||String(previousAlbum)!==String(playingAlbumId)||frontPreview.hidden))ensurePlayingCover();else frontPreview.dataset.pinned=String(isPlayingCoverPinned());if(!hasPlaybackAlbum()){if(wasActive)cancelFollowAnimation();followingNowPlaying=false}if(wasActive!==hasPlaybackAlbum()||String(previousAlbum)!==String(playingAlbumId))resumeFrontTimeout();const carouselPlayingIndex=playingCarouselIndex(),carouselPlayingId=carouselPlayingIndex>=0?String(albums[carouselPlayingIndex]?.[6]||''):'';if(hasPlaybackAlbum()&&carouselPlayingIndex>=0&&String(previousAlbum)!==String(playingAlbumId)&&(followingNowPlaying||KEEP_PLAYING_OPEN)){returnToPlayingAlbum(true);return}if(carouselPlayingIndex>=0&&String(idleReturnAlbumId||'')!==carouselPlayingId&&Date.now()-lastActivityAt>=IDLE_RETURN_MS)armIdleReturn(0);void followPlayingSource()}
async function getStatus(trackCount=1){if(!playerId)return null;return rpc(playerId,['status','-',trackCount,'tags:aluJenKNRAxE'])}
async function refreshStatus(){
    if(!playerId)return;
    const expectedPlayer=playerId,connection=connectionGeneration;
    try{const status=await getStatus();if(expectedPlayer===playerId&&connection===connectionGeneration)applyStatus(status)}
    catch(_){if(expectedPlayer===playerId&&connection===connectionGeneration){setConnection('Lyrion Music Server connection lost',false);scheduleReconnect()}}
}
async function selectStartupAlbum(status){
    stopFollowing();applyStatus(status);
    clearTimeout(idleTimer);idleTimer=0;
    if(hasPlaybackAlbum()&&playingAlbumId){
        position=target=modulo(Math.round(position),totalAlbums);
        hoveredAlbumIndex=-1;lastSelected=-1;renderAlbums();draw();
        root.classList.remove('is-starting');root.dataset.ready='true';
        await returnToPlayingAlbum(true);
        prefetchAround(selectedIndex());
        return;
    }
    const index=Math.floor(Math.random()*totalAlbums);
    await fetchBatch(Math.floor(index/PAGE_SIZE),false);
    position=target=modulo(Math.round(position),totalAlbums);
    hoveredAlbumIndex=-1;lastSelected=-1;renderAlbums();draw();
    root.classList.remove('is-starting');root.dataset.ready='true';
    await scrollToAlbumIndex(index);
    prefetchAround(selectedIndex());
}
function showNewAlbumToast(message){
    clearTimeout(newAlbumToastTimer);
    newAlbumToast.textContent=message;
    newAlbumToast.hidden=false;
    newAlbumToastTimer=setTimeout(()=>{newAlbumToast.hidden=true;newAlbumToastTimer=0},8000);
}
function canPreviewNewAlbum(){
    // Passive catalogue events never steal an active user's place, change
    // source, interrupt radio, or replace an explicitly opened cover.
    // A manual Library source hold prevents automatic Library/Spotify
    // switching, not an explicitly opted-in new-CD preview on this same
    // Library shelf. Recent interaction (15s) and open menus still protect
    // active browsing.
    return catalogueSource==='library'&&playingSource!=='external'&&
        Date.now()-lastActivityAt>=15000&&
        !randomAnimating&&!discoveryBusy&&!dragging&&!orderBusy&&!sourceFollowPending&&
        !root.querySelector('.bf-settings-overlay:not([hidden])')&&
        searchOverlay.hidden&&trackOverlay.hidden&&albumMenu.hidden&&orderMenu.hidden&&
        (frontPreview.hidden||isPlayingCoverPinned());
}
async function announceNewAlbums(newIds,connection){
    if(newAlbumAction==='none'||!newIds.length)return;
    const ids=new Set(newIds.map(String));
    const index=albums.findIndex(album=>album&&ids.has(String(album[6])));
    const album=index>=0?albums[index]:null;
    const message=newIds.length===1?
        'New album added'+(album?' · '+album[0]+' — '+album[1]:''):
        newIds.length+' new albums added';
    showNewAlbumToast(message);
    if(newAlbumAction!=='preview'||!album||!canPreviewNewAlbum())return;
    const activity=lastActivityAt,generation=catalogueGeneration,id=String(album[6]);
    cancelFollowAnimation();
    const arrived=await scrollToAlbumIndex(index);
    if(!arrived||connection!==connectionGeneration||generation!==catalogueGeneration||
       activity!==lastActivityAt||!canPreviewNewAlbum()||String(albums[index]?.[6])!==id)return;
    // Open a temporary manual-style cover; no LMS playback request is sent.
    // The existing front-preview timeout returns to the pinned playing cover.
    position=target=nearestPositionForIndex(index);
    hoveredAlbumIndex=-1;lastSelected=-1;renderAlbums();draw();
    openFrontPreview(albums[index],index,true);schedule();
}
async function seedObservedLibraryRevision(){
    // Read-only and fast: avoids treating a prior scan as a brand-new arrival
    // when a browser first opens on Spotify rather than Library.
    if(observedLibraryRevision!==null)return;
    try{
        const response=await fetch('/api/catalogue/status',{cache:'no-store'});
        if(!response.ok)return;
        const result=await response.json();
        if(typeof result.revision==='string')observedLibraryRevision=result.revision;
    }catch(_){/* No snapshot yet: first completed reconciliation is baseline. */}
}
async function handleLibraryEvent(){
    // This is a passive LMS status observation, not a command from LMS.
    // Carousel independently checks whether its library has changed.
    libraryRefreshPending=true;
    if(libraryRefreshing||randomAnimating||orderBusy)return;
    libraryRefreshing=true;updateBusyState();
    try{
        while(libraryRefreshPending){
            libraryRefreshPending=false;
            const connection=connectionGeneration;
            const response=await fetch('/api/catalogue/reconcile',{method:'POST',headers:{'X-Lyrion-Request':'1'}});
            if(!response.ok)throw Error('Could not check the LMS catalogue');
            const result=await response.json();
            if(connection!==connectionGeneration)return;
            const revision=typeof result.revision==='string'?result.revision:null;
            const newRevision=!!revision&&observedLibraryRevision!==null&&revision!==observedLibraryRevision;
            if(revision)observedLibraryRevision=revision;
            let newIds=newRevision&&Array.isArray(result.recent_new_album_ids)?
                result.recent_new_album_ids.filter(id=>typeof id==='string'&&id.length<=128):[];
            // The server's last-added list can be overtaken by an unrelated
            // catalogue refresh. If this viewer holds a COMPLETE previous
            // shelf, its identity set provides an independent baseline.
            // Do not infer arrivals from a partial/cold shelf or a retag.
            const priorRows=albums.filter(a=>a?.[13]!=='external'&&a?.[6]!=null);
            const priorIds=newRevision&&catalogueSource==='library'&&liveCatalogue&&
                preparedCatalogueCount!==null&&priorRows.length===preparedCatalogueCount?
                new Set(priorRows.map(a=>String(a[6]))):null;
            // Another browser may already have reconciled the shared server
            // snapshot. In that case "changed" is false relative to SERVER
            // memory, but this browser still has the older shelf.
            const countMismatch=Number.isSafeInteger(Number(result.count))&&
                preparedCatalogueCount!==null&&Number(result.count)!==preparedCatalogueCount;
            const revisionMismatch=typeof result.revision==='string'&&
                preparedCatalogueRevision!==null&&result.revision!==preparedCatalogueRevision;
            // Genre membership can change even when album rows don't.
            const needsRefresh=!!(result.changed||countMismatch||revisionMismatch||disabledGenres.size);
            if(!liveCatalogue||catalogueSource==='spotify'){
                // A Spotify shelf stays Spotify. Notification mode remains
                // useful there, but an arrival must not force a source switch.
                if(newAlbumAction!=='none'&&newIds.length)
                    showNewAlbumToast(newIds.length===1?'New Library album added':newIds.length+' new Library albums added');
                continue;
            }
            // A browser may have refreshed its shelf through another route
            // before its scan event runs. Still announce the newly observed
            // revision even if the catalogue itself needs no second refresh.
            if(needsRefresh){
                await refreshCatalogue({invalidate:false});
                if(connection!==connectionGeneration)return;
                if(!newIds.length&&priorIds){
                    newIds=albums.filter(a=>a?.[13]!=='external'&&a?.[6]!=null&&
                        !priorIds.has(String(a[6]))).map(a=>String(a[6])).slice(0,25);
                }
            }
            if(newIds.length)await announceNewAlbums(newIds,connection);
        }
    }catch(_){scheduleReconnect()}
    finally{
        libraryRefreshing=false;updateBusyState();
        if(hasPlaybackAlbum()&&playingSource!==catalogueSource)void followPlayingSource();
    }
}
const cometd=new CometDClient(applyStatus,state=>{root.dataset.liveUpdates=state==='live'?'true':state==='connecting'?'connecting':'false';emitStatus();if(state==='connecting')setConnection('Connecting to live updates…',false);else if(state==='live')setConnection(albumCountLabel()+' · live',true);else setConnection('Live updates lost · reconnecting',false)},handleLibraryEvent,()=>({albums:preparedCatalogueCount,created:preparedCatalogueCreated}));
function openSearch(){searchToken++;clearTimeout(searchTimer);searchInput.value='';searchResults.replaceChildren();searchStatus.textContent='Type at least two characters.';searchOverlay.hidden=false;searchInput.focus()}function closeSearch(){searchOverlay.hidden=true;searchToken++;clearTimeout(searchTimer)}function centreAlbumIndex(index,animate=true){if(randomAnimating||!Number.isFinite(index)||index<0)return;stopFollowing();const destination=nearestPositionForIndex(index);if(animate){target=destination;schedule()}else{position=target=destination;draw()}}
async function navigateToAlbum(id){searchStatus.textContent='Locating album…';try{let i=albums.findIndex(album=>album&&String(album[6])===String(id));if(i<0&&catalogueSource!=='spotify')i=await locateAlbum(id);if(i<0)throw 0;closeSearch();followingNowPlaying=false;cancelFollowAnimation();pinnedRequest++;if(!isPlayingCoverPinned())closeFrontPreview(true);const arrived=await scrollToAlbumIndex(i);if(arrived){position=target=nearestPositionForIndex(i);renderAlbums();draw()}}catch(_){searchStatus.textContent='That album could not be located.'}}
function renderSearchResults(results){searchResults.replaceChildren();for(const album of results){const b=document.createElement('button');b.className='bf-search-result';b.type='button';const img=document.createElement('img');img.alt='';if(album[8])img.src=album[8];const c=document.createElement('span'),t=document.createElement('strong'),a=document.createElement('span');t.textContent=album[0];a.textContent=album[1];c.append(t,a);b.append(img,c);b.onclick=()=>selectSearchAlbum(album);searchResults.append(b)}}
async function selectSearchAlbum(album){let existing=albums.find(a=>a&&String(a[6])===String(album[6]));if(!existing&&catalogueSource==='spotify'){album[15]='search-preview';albums.push(album);totalAlbums=albums.length;existing=album;catalogueGeneration++;rebuildAlbumIndex();renderAlbums();draw()}const i=albums.indexOf(existing);if(i<0)return;closeSearch();followingNowPlaying=false;cancelFollowAnimation();pinnedRequest++;if(!isPlayingCoverPinned())closeFrontPreview(true);const destination=nearestPositionForIndex(i);const arrived=await scrollToAlbumIndex(i,true);if(!arrived)return;position=target=destination;hoveredAlbumIndex=-1;lastSelected=-1;renderAlbums();draw();openFrontPreview(existing,i,true);target=nearestPositionForIndex(i);schedule();}
async function runSearch(query){const value=query.trim(),token=++searchToken;if(value.length<2){searchResults.replaceChildren();searchStatus.textContent='Type at least two characters.';return}searchStatus.textContent=catalogueSource==='spotify'?'Searching Spotify albums…':'Searching LMS…';try{if(catalogueSource==='spotify'){const result=await spotifyProvider.search(value);if(token!==searchToken)return;const matches=result.albums;renderSearchResults(matches);searchStatus.textContent=matches.length?matches.length+' Spotify album'+(matches.length===1?'':'s'):'No matching Spotify albums.';return}const result=await lmsProvider.search(value);if(token!==searchToken)return;const matches=result.albums;renderSearchResults(matches);searchStatus.textContent=matches.length?matches.length+' matches':'No matching albums.'}catch(error){if(token!==searchToken)return;console.error('Carousel album search failed:',error);const message=String(error?.message||error||'Unknown error');searchStatus.textContent=/LMS server changed during request/.test(message)?'LMS settings changed. Please retry search.':/HTTP 50[234]|Failed to fetch|NetworkError|Load failed/i.test(message)?'Cannot reach LMS search. Check the server connection.':'Album search failed: '+message.slice(0,140);}}
async function jumpToLetter(letter){
    searchStatus.textContent='Finding '+letter+'…';
    const generation=catalogueGeneration;
    const go=()=>{
        const index=alphabetIndex.get(letter);
        if(index===undefined)return false;
        closeSearch();centreAlbumIndex(index);return true;
    };
    if(go())return;
    // The server-prepared ordering is normally complete. Retain the bounded
    // fallback for partially loaded LMS catalogues, but never scan the array
    // after each page: storeBatch updates alphabetIndex incrementally.
    if(catalogueSource==='library'&&liveCatalogue&&loadedBatches.size<batchCount()){
        try{
            for(let b=0;b<batchCount();b++){
                if(generation!==catalogueGeneration)return;
                await fetchBatch(b,false);
                if(generation!==catalogueGeneration)return;
                if(go())return;
            }
        }catch(_){scheduleReconnect();return}
    }
    searchStatus.textContent='No albums under '+letter+'.';
}for(const letter of 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'){const b=document.createElement('button');b.className='bf-letter';b.type='button';b.textContent=letter;b.onclick=()=>jumpToLetter(letter);alphabet.append(b)}
function cancelFollowAnimation(){followRequest++;if(followAnimation){const animation=followAnimation;followAnimation=null;target=position;animation.resolve(false)}}
function browseWithArrow(direction){
    if(!totalAlbums||orderBusy||libraryRefreshing)return;
    finishCoverOpening();
    followingNowPlaying=false;cancelFollowAnimation();pinnedRequest++;
    // Arrow scrolling never closes or replaces an open jewel case.
    target=shelfPosition(boundedShelf()?target+direction:Math.round(target)+direction);
    schedule();
}
function stopFollowing(){followingNowPlaying=false;cancelFollowAnimation();closeFrontPreview()}
function scrollToAlbumIndex(index,allowPointerMovement=false){
    const destination=shelfPosition(nearestPositionForIndex(index)),distance=Math.abs(destination-position);
    if(distance<.015){position=target=destination;draw();return Promise.resolve(true)}
    return new Promise(resolve=>{
        followAnimation={from:position,to:destination,allowPointerMovement,start:performance.now(),duration:Math.min(RANDOM_SCROLL_MAX_MS,Math.max(450,250+distance*45)),resolve};
        target=destination;schedule();
    });
}
function armIdleReturn(delayOverride=null){clearTimeout(idleTimer);if(IDLE_RETURN_MS<=0)return;const elapsed=Date.now()-lastActivityAt,delay=delayOverride===null?Math.max(0,IDLE_RETURN_MS-elapsed):delayOverride;idleTimer=setTimeout(()=>returnToPlayingAlbum(),delay)}
function noteUserActivity(event){if(demoActive)return;if(!discoveryBusy&&!(event?.type==='pointermove'&&followAnimation?.allowPointerMovement))cancelFollowAnimation();if(sourceBrowseHeld())armSourceBrowseHold();lastActivityAt=Date.now();idleReturnAlbumId=null;armIdleReturn()}
async function returnToPlayingAlbum(immediate=false){if(demoActive||fastNavigator.visible())return;
    clearTimeout(idleTimer);idleTimer=0;
    if(!immediate&&Date.now()-lastActivityAt<IDLE_RETURN_MS){armIdleReturn();return}
    if(randomAnimating||discoveryBusy||dragging||orderBusy||libraryRefreshing||root.querySelector('.bf-settings-overlay:not([hidden])')||!searchOverlay.hidden||!trackOverlay.hidden||!albumMenu.hidden||!orderMenu.hidden){clearTimeout(idleTimer);idleTimer=setTimeout(()=>returnToPlayingAlbum(immediate),1000);return}
    if(!hasPlaybackAlbum())return;
    if(sourceBrowseHeld()&&catalogueSource!==playingSource)return;
    // A manual preview owns the visible case until its own timeout or the
    // user selects another spine. The idle return must not preempt it.
    if(!frontPreview.hidden&&!isPlayingCoverPinned())return;
    cancelFollowAnimation();
    const request=followRequest,expected=playingAlbumId==null?'':String(playingAlbumId),snapshot=lastActivityAt;
    followingNowPlaying=true;
    try{
        let i=playingCarouselIndex();
        if(i<0&&expected)i=await locateAlbum(expected);
        if(i<0)return;
        const carouselId=String(albums[i]?.[6]||'');idleReturnAlbumId=carouselId;
        if(request!==followRequest||lastActivityAt!==snapshot||!hasPlaybackAlbum()||(expected&&playingAlbumId!=null&&String(playingAlbumId)!==expected))return;
        closeSearch();
        // Preserve the SAME enlarged playing cover throughout the idle-return
        // animation. Reposition it via syncShelfDom(), never hide then reopen.
        const playingCover=albums[i];
        if(frontPreview.hidden||frontPreviewAlbum!==playingCover)openFrontPreview(playingCover,i);
        const arrived=await scrollToAlbumIndex(i);
        if(arrived&&request===followRequest&&hasPlaybackAlbum()&&(!expected||playingAlbumId==null||String(playingAlbumId)===expected)){
            updateMeta(true);
            if(frontPreview.hidden||frontPreviewAlbum!==albums[i])openFrontPreview(albums[i],i);
        }
    }catch(_){if(request===followRequest){idleReturnAlbumId=null;scheduleReconnect()}}
}
async function loadAlbum(album){if(!playerId||!album?.[6])return;if(album[13]==='external'){await togglePlayback();return;}const provider=album[13]==='spotify'?spotifyProvider:lmsProvider;const result=await provider.play(album);if(result?.saved){const selectedId=album[6],catalogue=await spotifyProvider.load();albums=catalogue.albums;totalAlbums=libraryAlbumCount=albums.length;catalogueGeneration++;rebuildAlbumIndex();if(catalogueSource==='spotify')await setDisplayOrder(sourceOrderModes.spotify);const i=indexForAlbumId(selectedId);position=target=i>=0?i:0;renderAlbums();draw()}else if(result?.error)setConnection('Playing · could not save album to Spotify library',false);await refreshStatus();setTimeout(refreshStatus,350)}async function togglePlayback(){if(!playerId)return;try{await rpc(playerId,['pause']);await refreshStatus();setTimeout(refreshStatus,250)}catch(_){setConnection('Playback command failed',false);scheduleReconnect()}}
async function skipTrack(direction){if(!playerId)return;try{await rpc(playerId,['playlist','index',direction>0?'+1':'-1']);await refreshStatus();setTimeout(refreshStatus,250)}catch(_){setConnection(direction>0?'Could not play the next track':'Could not play the previous track',false);scheduleReconnect()}}
const albumMenu=root.querySelector('.bf-album-menu'),albumMenuTitle=root.querySelector('.bf-album-menu-title'),clearPlayButton=root.querySelector('.bf-clear-play'),playNowButton=root.querySelector('.bf-play-now'),playNextButton=root.querySelector('.bf-play-next'),addQueueButton=root.querySelector('.bf-add-queue'),trackListOpen=root.querySelector('.bf-track-list-open'),trackOverlay=root.querySelector('.bf-track-overlay'),trackClose=root.querySelector('.bf-track-close'),trackPlayNow=root.querySelector('.bf-track-play-now'),trackTitle=root.querySelector('#bf-track-title'),trackDetails=root.querySelector('.bf-track-details'),trackSpotifyLink=root.querySelector('.bf-track-spotify-link'),trackStatus=root.querySelector('.bf-track-status'),trackList=root.querySelector('.bf-track-list');let menuAlbum=null,menuIdleTimer=0,longPressTimer=0,longPressAlbum=null,longPressX=0,longPressY=0;
root.addEventListener('contextmenu',event=>event.preventDefault());
root.addEventListener('pointerdown',event=>{if(event.button!==0)event.stopPropagation()},true);
document.addEventListener('pointermove',event=>{
    const changed=event.clientX!==lastPointerClientX||event.clientY!==lastPointerClientY;
    const overShelf=stage.contains(event.target)||frontPreview.contains(event.target);
    if(changed&&overShelf)noteUserActivity(event);
    // Ignore mouse hover during discovery animation, and until the pointer
    // genuinely moves over the shelf again after the selected cover opens.
    if(discoveryHoverSuspended&&changed&&overShelf&&!discoveryBusy)discoveryHoverSuspended=false;
    lastPointerClientX=event.clientX;lastPointerClientY=event.clientY;
    updateHoveredAlbumFromPoint(true);
},{passive:true});
document.addEventListener('pointerout',event=>{
    if(!event.relatedTarget){lastPointerClientX=lastPointerClientY=-1;updateHoveredAlbumFromPoint(true)}
});
function closeAlbumMenu(){clearTimeout(menuIdleTimer);menuIdleTimer=0;albumMenu.hidden=true;menuAlbum=null}
const albumDiscLabel=root.querySelector('.bf-album-disc-label'),albumDiscSelect=root.querySelector('.bf-album-disc');
let menuRequest=0,menuTracks=[];
function updateAlbumActionLabels(){
    const scope=albumDiscSelect.value?'disc '+albumDiscSelect.value:(Number(menuAlbum?.[17])>1?'full album':'album');
    clearPlayButton.textContent='Clear queue and play '+scope;
    playNowButton.textContent='Replace current album and play '+scope;
    playNextButton.textContent='Play '+scope+' after current album';
    addQueueButton.textContent='Add '+scope+' to end of queue';
}
function positionAlbumMenu(event){
    albumMenu.style.left=Math.max(12,Math.min(event.clientX,window.innerWidth-albumMenu.offsetWidth-12))+'px';
    albumMenu.style.top=Math.max(12,Math.min(event.clientY,window.innerHeight-albumMenu.getBoundingClientRect().height-12))+'px';
}
async function albumTracks(album){
    const tracks=[];
    for(let offset=0;;){
        const result=await rpc('0',['tracks',offset,500,'album_id:'+album[6],'sort:tracknum','tags:ti']);
        const page=result.titles_loop||[];tracks.push(...page);offset+=page.length;
        if(!page.length||offset>=(Number(result.count)||page.length))break;
    }
    return sortAlbumTracks(tracks);
}
async function openAlbumMenu(album,event){
    if(album?.[13]==='external')return;
    closeAlbumMenu();closeOrderMenu();menuAlbum=album;menuTracks=[];const request=++menuRequest;
    const spotify=album?.[13]==='spotify';playNowButton.hidden=spotify;playNextButton.hidden=spotify;addQueueButton.hidden=spotify;trackListOpen.hidden=false;
    albumDiscLabel.hidden=true;albumDiscSelect.replaceChildren();albumDiscSelect.value='';updateAlbumActionLabels();
    albumMenuTitle.textContent=album[0]+' — '+album[1];albumMenu.hidden=false;positionAlbumMenu(event);
    if(MENU_TIMEOUT_MS>0)menuIdleTimer=setTimeout(closeAlbumMenu,MENU_TIMEOUT_MS);
    clearPlayButton.focus();
    if(spotify||!(Number(album[17])>1))return;
    albumDiscLabel.hidden=false;albumDiscSelect.disabled=true;
    const full=document.createElement('option');full.value='';full.textContent='Full album';albumDiscSelect.append(full);positionAlbumMenu(event);
    try{
        const tracks=await albumTracks(album);
        if(request!==menuRequest||menuAlbum!==album||albumMenu.hidden)return;
        menuTracks=tracks;
        const discs=new Map();
        for(const track of tracks){const disc=albumTrackNumber(track.disc)??1;if(!discs.get(disc))discs.set(disc,track.discsubtitle||'')}
        for(const [disc,title] of discs){const option=document.createElement('option');option.value=String(disc);option.textContent='Disc '+disc+(title?' — '+title:'');albumDiscSelect.append(option)}
        albumDiscSelect.disabled=discs.size<2;positionAlbumMenu(event);
    }catch(_){if(request===menuRequest&&menuAlbum===album&&!albumMenu.hidden){full.textContent='Full album (disc list unavailable)'}}
}
function selectedAlbumFilter(){
    const disc=albumTrackNumber(albumDiscSelect.value);
    if(disc===null)return null;
    const tracks=menuTracks.filter(track=>(albumTrackNumber(track.disc)??1)===disc);
    if(!tracks.length||tracks.some(track=>!/^\d+$/.test(String(track.id))))throw Error('Disc tracks unavailable');
    return 'track_id:'+tracks.map(track=>track.id).join(',');
}
function runAlbumMenuAction(action){
    try{return action(menuAlbum,selectedAlbumFilter())}
    catch(_){setConnection('Disc tracks unavailable; reopen the album menu and try again',false)}
}
albumDiscSelect.onchange=()=>{noteUserActivity();updateAlbumActionLabels();if(MENU_TIMEOUT_MS>0){clearTimeout(menuIdleTimer);menuIdleTimer=setTimeout(closeAlbumMenu,MENU_TIMEOUT_MS)}};
async function queueAlbum(album,playNext,filter=null){closeAlbumMenu();if(!playerId||!album?.[6])return;try{let command=['playlistcontrol','cmd:add',filter||'album_id:'+album[6]];if(playNext){const status=await getStatus(1000),tracks=status?.playlist_loop||[],currentIndex=Number(status?.playlist_cur_index),currentAlbumId=String(tracks[0]?.album_id||'');let albumTrackCount=0;while(albumTrackCount<tracks.length&&String(tracks[albumTrackCount]?.album_id||'')===currentAlbumId)albumTrackCount++;if(Number.isFinite(currentIndex)&&albumTrackCount>0)command=['playlistcontrol','cmd:insert','index:'+(currentIndex+albumTrackCount),filter||'album_id:'+album[6]]}await rpc(playerId,command);setConnection(playNext?'Selection added after the current album':'Selection added to end of queue',true);setTimeout(refreshStatus,350)}catch(_){setConnection('Could not update the playlist',false);scheduleReconnect()}}
async function playAlbumNow(album,filter=null){closeAlbumMenu();if(!playerId||!album?.[6])return;try{const status=await rpc(playerId,['status',0,1000,'tags:alJen']),tracks=status?.playlist_loop||[],currentIndex=Number(status?.playlist_cur_index),currentTrack=tracks[currentIndex];if(!tracks.length){await rpc(playerId,['playlistcontrol','cmd:load',filter||'album_id:'+album[6]]);await refreshStatus();return}if(!Number.isFinite(currentIndex)||!currentTrack?.album_id)throw Error('Current album unavailable');const currentAlbumId=String(currentTrack.album_id);let start=currentIndex,end=currentIndex;while(start>0&&String(tracks[start-1]?.album_id||'')===currentAlbumId)start--;while(end+1<tracks.length&&String(tracks[end+1]?.album_id||'')===currentAlbumId)end++;for(let index=end;index>=start;index--)await rpc(playerId,['playlistcontrol','cmd:delete','index:'+index]);await rpc(playerId,['playlistcontrol','cmd:insert','index:0',filter||'album_id:'+album[6]]);await rpc(playerId,['playlist','index',0]);await refreshStatus();setTimeout(refreshStatus,350)}catch(_){setConnection('Could not play album now',false);scheduleReconnect()}}
async function clearPlaylistAndPlay(album,filter=null){closeAlbumMenu();if(!playerId||!album?.[6])return;try{if(filter){await rpc(playerId,['playlistcontrol','cmd:load',filter]);await refreshStatus()}else await loadAlbum(album);setConnection('Queue cleared; playing '+album[0]+(filter?' — selected disc':' from the beginning'),true)}catch(_){setConnection('Could not clear playlist and play album',false);scheduleReconnect()}}
let trackRequest=0,trackAlbum=null;
function closeTrackList(){trackRequest++;trackAlbum=null;trackOverlay.hidden=true;trackSpotifyLink.hidden=true;trackSpotifyLink.removeAttribute('href');trackList.replaceChildren()}
// The LMS track query defaults to title order. Keep disc order, then track
// number, and retain upstream order for missing/ambiguous track numbers.
function albumTrackNumber(value){
    const match=String(value??'').trim().match(/^(\d+)(?:\s*\/\s*\d+)?$/);
    return match&&Number(match[1])>0?Number(match[1]):null;
}
function sortAlbumTracks(tracks){
    return tracks.map((track,index)=>({track,index})).sort((a,b)=>{
        const ad=albumTrackNumber(a.track.disc)??1,bd=albumTrackNumber(b.track.disc)??1;
        if(ad!==bd)return ad-bd;
        const at=albumTrackNumber(a.track.tracknum),bt=albumTrackNumber(b.track.tracknum);
        if(at!==null&&bt!==null&&at!==bt)return at-bt;
        return a.index-b.index;
    }).map(item=>item.track);
}
function distinctTrackArtist(track,albumArtist){
    const artist=String(track?.trackartist||track?.artist||'').trim();
    return artist&&artist.toLocaleLowerCase()!==String(albumArtist||'').trim().toLocaleLowerCase()?artist:'';
}
async function showTrackList(album){
    closeAlbumMenu();if(!album?.[6])return;
    const request=++trackRequest,spotify=album?.[13]==='spotify';trackAlbum=album;trackPlayNow.hidden=false;trackPlayNow.disabled=!playerId;
    const initialSpotifyUrl=spotify?spotifyAlbumUrl(album[16]):'';
    const spotifySearchUrl=spotify?spotifyAlbumSearchUrl(album[0],album[1]):'';
    const initialDestination=initialSpotifyUrl||spotifySearchUrl;
    trackSpotifyLink.hidden=!initialDestination;
    trackSpotifyLink.textContent=initialSpotifyUrl?'Open album in Spotify ↗':'Find album on Spotify ↗';
    if(initialDestination)trackSpotifyLink.href=initialDestination;else trackSpotifyLink.removeAttribute('href');
    trackTitle.textContent=album[0];trackDetails.textContent=album[1]+(album[10]?' · '+album[10]:'');
    trackStatus.textContent='Loading album information…';trackList.replaceChildren();trackOverlay.hidden=false;trackClose.focus();
    try{
        let tracks=[],genre='',year=album[10]||'';
        if(spotify){
            const info=await spotifyAlbumInformation(playerId,{spottyItemId:album[14],spotifyUrl:album[16]});
            tracks=info.tracks||[];genre=info.genre||'';year=info.year||year;
            if(request===trackRequest&&!trackOverlay.hidden){
                const exact=initialSpotifyUrl||spotifyAlbumUrl(info.spotifyUrl);
                const resolved=exact||spotifySearchUrl;
                trackSpotifyLink.hidden=!resolved;
                trackSpotifyLink.textContent=exact?'Open album in Spotify ↗':'Find album on Spotify ↗';
                if(resolved)trackSpotifyLink.href=resolved;else trackSpotifyLink.removeAttribute('href');
            }
        }else{
            const [trackResult,albumResult,genreResult]=await Promise.all([
                rpc('0',['tracks',0,1000,'album_id:'+album[6],'sort:tracknum','tags:altnidA']),
                rpc('0',['albums',0,1,'album_id:'+album[6],'tags:ajly']),
                rpc('0',['genres',0,10000,'album_id:'+album[6]]).catch(()=>null)
            ]);
            tracks=sortAlbumTracks(trackResult.titles_loop||[]);
            const detail=(albumResult.albums_loop||[])[0]||{};
            const uniqueGenres=new Map();
            for(const row of genreResult?.genres_loop||[]){
                const name=typeof row.genre==='string'?row.genre.trim():'';
                if(name&&!uniqueGenres.has(name.toLocaleLowerCase()))uniqueGenres.set(name.toLocaleLowerCase(),name);
            }
            genre=[...uniqueGenres.values()].sort((a,b)=>a.localeCompare(b,undefined,{sensitivity:'base'})).join(', ');
            year=detail.year||year;
        }
        tracks=sortAlbumTracks(tracks);
        if(request!==trackRequest||trackOverlay.hidden)return;
        const details=[album[1],year,genre].filter(Boolean);trackDetails.textContent=details.join(' · ');
        if(!tracks.length){trackStatus.textContent=spotify?'No track list returned by Spotty.':'No tracks found.';return}
        trackStatus.textContent='';
        const multiDisc=new Set(tracks.map(track=>albumTrackNumber(track.disc)??1)).size>1;
        let displayedDisc=null;
        tracks.forEach((track,index)=>{
            const disc=albumTrackNumber(track.disc)??1;
            if(multiDisc&&disc!==displayedDisc){
                const separator=document.createElement('li');
                separator.className='bf-disc-heading';
                separator.textContent='Disc '+disc;
                trackList.append(separator);
                displayedDisc=disc;
            }
            const item=document.createElement('li'),number=document.createElement('span');
            number.textContent=track.tracknum||index+1;
            const title=document.createElement('span'),artist=distinctTrackArtist(track,album[1]);
            title.textContent=(track.title||'Untitled')+(artist?' — '+artist:'');
            const duration=document.createElement('span');
            duration.textContent=track.duration?formatTime(track.duration):'';
            item.append(number,title,duration);trackList.append(item);
        })
    }catch(_){if(request!==trackRequest)return;trackStatus.textContent=spotify?'Spotify album information is unavailable from Spotty.':'Track list unavailable while LMS reconnects.'}
}
const queueScrim=root.querySelector('.bf-queue-scrim'),queueDrawer=root.querySelector('.bf-queue-drawer'),queueGrip=root.querySelector('.bf-queue-grip'),queueClose=root.querySelector('.bf-queue-close'),queueStatus=root.querySelector('.bf-queue-status'),queueList=root.querySelector('.bf-queue-list'),queuePosition=root.querySelector('.bf-queue-position'),queueProgress=root.querySelector('.bf-queue-progress');let queueTotal=null,queueIndex=null;let queueRequest=0,queueSelectionRequest=0,queueGesture=null;
function closeQueue(){queueRequest++;queueDrawer.classList.remove('is-open');queueScrim.classList.remove('is-open');queueDrawer.setAttribute('aria-hidden','true');queueScrim.setAttribute('aria-hidden','true');queueOpen.setAttribute('aria-expanded','false')}
function renderQueuePosition(){
    const valid=Number.isInteger(queueTotal)&&queueTotal>0&&Number.isInteger(queueIndex)&&queueIndex>=0&&queueIndex<queueTotal;
    queuePosition.hidden=queueProgress.hidden=!valid;
    queuePosition.textContent=valid?`${queueIndex+1} / ${queueTotal}`:'';
    queueProgress.textContent=valid?`Track ${queueIndex+1} of ${queueTotal}`:'';
    queuePosition.setAttribute('aria-label',valid?`Queue track ${queueIndex+1} of ${queueTotal}`:'Queue empty');
}
function updateQueuePosition(status){
    if(status.playlist_tracks!==undefined){const count=Number(status.playlist_tracks);queueTotal=Number.isInteger(count)&&count>=0?count:null;if(queueTotal===0)queueIndex=null;}
    if(status.playlist_cur_index!==undefined){const index=Number(status.playlist_cur_index);queueIndex=Number.isInteger(index)&&index>=0?index:null;}
    renderQueuePosition();
}
function resetQueuePosition(){queueTotal=queueIndex=null;renderQueuePosition();}
function updateQueueCurrent(index){
    if(Number.isInteger(index)&&index>=0){queueIndex=index;renderQueuePosition();}
    if(!queueDrawer.classList.contains('is-open')||!Number.isFinite(index))return;
    for(const item of queueList.children){
        const current=Number(item.dataset.queueIndex)===index,button=item.querySelector('.bf-queue-item');
        item.classList.toggle('is-current',current);
        if(current)button?.setAttribute('aria-current','true');else button?.removeAttribute('aria-current');
    }
}
function queueItem(track,index,currentIndex){const item=document.createElement('li'),button=document.createElement('button'),number=document.createElement('span'),copy=document.createElement('span'),title=document.createElement('strong'),detail=document.createElement('span'),duration=document.createElement('span');item.dataset.queueIndex=String(index);button.type='button';button.className='bf-queue-item';button.setAttribute('aria-label','Play '+(track.title||'Untitled'));number.className='bf-queue-number';number.textContent=String(index+1);title.textContent=track.title||'Untitled';detail.textContent=[track.artist,track.album].filter(Boolean).join(' · ');duration.textContent=track.duration?formatTime(track.duration):'';copy.append(title,detail);button.append(number,copy,duration);item.append(button);if(index===currentIndex){item.classList.add('is-current');button.setAttribute('aria-current','true')}button.onclick=async()=>{if(!playerId)return;const request=queueRequest,selection=++queueSelectionRequest,expectedPlayer=playerId;try{await rpc(expectedPlayer,['playlist','index',index]);if(request!==queueRequest||selection!==queueSelectionRequest||expectedPlayer!==playerId)return;updateQueueCurrent(index);await refreshStatus()}catch(_){if(request===queueRequest&&selection===queueSelectionRequest&&expectedPlayer===playerId)queueStatus.textContent='Could not select that track.'}};return item}
async function openQueue(){if(!playerId)return;const request=++queueRequest;queueDrawer.classList.add('is-open');queueScrim.classList.add('is-open');queueDrawer.setAttribute('aria-hidden','false');queueScrim.setAttribute('aria-hidden','false');queueOpen.setAttribute('aria-expanded','true');queueStatus.textContent='Loading queue…';queueList.replaceChildren();try{const result=await rpc(playerId,['status',0,1000,'tags:alJen']);if(request!==queueRequest)return;const tracks=result.playlist_loop||[],currentIndex=Number(result.playlist_cur_index);updateQueuePosition(result);const total=queueTotal??tracks.length;queueStatus.textContent=total?total+' track'+(total===1?'':'s'):'The queue is empty.';queueList.replaceChildren(...tracks.map((track,index)=>queueItem(track,index,currentIndex)));queueList.querySelector('.is-current')?.scrollIntoView?.({block:'center'});queueClose.focus()}catch(_){if(request===queueRequest)queueStatus.textContent='Queue unavailable while LMS reconnects.'}}
function beginQueueGesture(event){if(event.button!==0)return;queueGesture={id:event.pointerId,y:event.clientY};event.currentTarget.setPointerCapture?.(event.pointerId)}
function finishQueueGesture(event,opening){if(!queueGesture||event.pointerId!==queueGesture.id)return;const distance=queueGesture.y-event.clientY;queueGesture=null;if((opening&&distance>35)||(!opening&&distance<-35))opening?openQueue():closeQueue()}
queueOpen.addEventListener('pointerdown',beginQueueGesture);queueOpen.addEventListener('pointerup',event=>finishQueueGesture(event,true));queueOpen.onclick=openQueue;queueGrip.addEventListener('pointerdown',beginQueueGesture);queueGrip.addEventListener('pointerup',event=>finishQueueGesture(event,false));queueGrip.onclick=closeQueue;queueClose.onclick=closeQueue;queueScrim.onclick=closeQueue;playerSelect.addEventListener('change',()=>{closeQueue();resetQueuePosition()});document.addEventListener('keydown',event=>{if(event.key==='Escape'&&queueDrawer.classList.contains('is-open')){event.stopImmediatePropagation();closeQueue();queueOpen.focus()}},true);
clearPlayButton.onclick=()=>runAlbumMenuAction(clearPlaylistAndPlay);playNowButton.onclick=()=>runAlbumMenuAction(playAlbumNow);playNextButton.onclick=()=>runAlbumMenuAction((album,filter)=>queueAlbum(album,true,filter));addQueueButton.onclick=()=>runAlbumMenuAction((album,filter)=>queueAlbum(album,false,filter));trackListOpen.onclick=()=>showTrackList(menuAlbum);trackPlayNow.onclick=async()=>{const album=trackAlbum;if(!album||!playerId||trackPlayNow.disabled)return;trackPlayNow.disabled=true;try{if(album[13]==='spotify')await loadAlbum(album);else await playAlbumNow(album);if(trackAlbum===album)closeTrackList()}catch(_){if(trackAlbum===album){trackStatus.textContent='Could not play album. Please try again.';trackPlayNow.disabled=false}}};trackClose.onclick=closeTrackList;trackOverlay.onclick=event=>{if(event.target===trackOverlay)closeTrackList()};
function cancelLongPress(){clearTimeout(longPressTimer);longPressTimer=0;longPressAlbum=null}
document.addEventListener('pointerdown',event=>{if(randomAnimating)return;const element=event.target.closest('.bf-album');if(!element)return;const index=Number(element.dataset.index);longPressAlbum=albums[index];longPressX=event.clientX;longPressY=event.clientY;longPressTimer=setTimeout(()=>{if(!longPressAlbum)return;dragging=false;moved=true;stage.classList.remove('is-dragging');openAlbumMenu(longPressAlbum,event);cancelLongPress()},550)},true);
document.addEventListener('pointermove',event=>{if(longPressTimer&&Math.hypot(event.clientX-longPressX,event.clientY-longPressY)>10)cancelLongPress()},true);
document.addEventListener('pointerdown',event=>{if(event.button!==0)cancelLongPress()},true);
document.addEventListener('pointerup',cancelLongPress,true);document.addEventListener('pointercancel',cancelLongPress,true);
document.addEventListener('wheel',event=>{if(!stage.contains(event.target)&&!frontPreview.contains(event.target))return;followingNowPlaying=false;cancelFollowAnimation();if(!albumMenu.hidden)closeAlbumMenu();if(!orderMenu.hidden)closeOrderMenu();if(!discoveryMenu.hidden)closeDiscoveryMenu()},true);
document.addEventListener('contextmenu',event=>{const element=event.target.closest('.bf-album');if(!element)return;event.preventDefault();const album=albums[Number(element.dataset.index)];if(album){resetFastNavigationOnAlbumSelection();openAlbumMenu(album,event)}},true);
document.addEventListener('pointerdown',event=>{if(!albumMenu.hidden&&!albumMenu.contains(event.target))closeAlbumMenu();if(!orderMenu.hidden&&!orderMenu.contains(event.target)&&event.target!==orderToggle)closeOrderMenu()},true);document.addEventListener('keydown',event=>{if(event.defaultPrevented)return;if(event.key==='Escape'&&!searchOverlay.hidden)closeSearch();else if(event.key==='Escape'&&!trackOverlay.hidden)closeTrackList();else if(event.key==='Escape'&&!albumMenu.hidden)closeAlbumMenu();else if(event.key==='Escape'&&!orderMenu.hidden)closeOrderMenu();else if(event.key==='Escape'&&!discoveryMenu.hidden)closeDiscoveryMenu();else if(event.key==='Escape'&&!frontPreview.hidden)closeFrontPreview(false,true)});
// Keep the cloverleaf short-press action unchanged. A long press offers
// album-level discovery without modifying playback or the catalogue order.
const DISCOVERY_HOLD_MS=600,DISCOVERY_PAGE_SIZE=100;
let discoveryHoldTimer=0,discoveryHoldPointer=null,discoveryHoldX=0,discoveryHoldY=0;
let suppressRandomClick=false;
function closeDiscoveryMenu(){discoveryMenu.hidden=true;randomPlay.setAttribute('aria-expanded','false')}
function openDiscoveryMenu(){
    if(randomPlay.disabled||discoveryBusy)return;
    closeOrderMenu();closeAlbumMenu();
    const bounds=randomPlay.getBoundingClientRect();
    discoveryMenu.hidden=false;
    discoveryMenu.style.left=Math.max(12,Math.min(bounds.left,window.innerWidth-292))+'px';
    discoveryMenu.style.bottom=Math.max(12,window.innerHeight-bounds.top+8)+'px';
    randomPlay.setAttribute('aria-expanded','true');
    discoveryMenu.querySelector('[data-discover]')?.focus();
}
function cancelDiscoveryHold(){clearTimeout(discoveryHoldTimer);discoveryHoldTimer=0;discoveryHoldPointer=null}
randomPlay.setAttribute('aria-haspopup','menu');
randomPlay.setAttribute('aria-expanded','false');
randomPlay.addEventListener('pointerdown',event=>{
    if(event.button!==0||randomPlay.disabled)return;
    cancelDiscoveryHold();
    discoveryHoldPointer=event.pointerId;discoveryHoldX=event.clientX;discoveryHoldY=event.clientY;
    discoveryHoldTimer=setTimeout(()=>{
        discoveryHoldTimer=0;discoveryHoldPointer=null;
        suppressRandomClick=true;
        openDiscoveryMenu();
    },DISCOVERY_HOLD_MS);
});
randomPlay.addEventListener('pointermove',event=>{
    if(discoveryHoldTimer&&event.pointerId===discoveryHoldPointer&&Math.hypot(event.clientX-discoveryHoldX,event.clientY-discoveryHoldY)>12)cancelDiscoveryHold();
});
randomPlay.addEventListener('pointerup',()=>{
    cancelDiscoveryHold();
    // The synthetic click following a long touch arrives after pointerup.
    if(suppressRandomClick)setTimeout(()=>{suppressRandomClick=false},0);
});
randomPlay.addEventListener('pointercancel',()=>{cancelDiscoveryHold();suppressRandomClick=false});
randomPlay.addEventListener('pointerleave',cancelDiscoveryHold);
randomPlay.addEventListener('contextmenu',event=>{event.preventDefault();cancelDiscoveryHold();suppressRandomClick=true;openDiscoveryMenu();setTimeout(()=>{suppressRandomClick=false},0)});
randomPlay.addEventListener('keydown',event=>{
    if(event.key==='ContextMenu'||(event.shiftKey&&event.key==='F10')){
        event.preventDefault();openDiscoveryMenu();
    }
});
document.addEventListener('pointerdown',event=>{
    if(!discoveryMenu.hidden&&!discoveryMenu.contains(event.target)&&!randomPlay.contains(event.target))closeDiscoveryMenu();
},true);
document.addEventListener('keydown',event=>{
    if(event.key==='Escape'&&!discoveryMenu.hidden){event.preventDefault();closeDiscoveryMenu();randomPlay.focus()}
},true);

// LMS 9.1 exposes album ordering by recentlyplayed and playcount. Request
// only the tail of those orderings, where overlooked releases are found.
// Intersect with the already genre-filtered local CD shelf by album ID.
async function chooseDiscoveryAlbum(sort){
    const first=await rpc('0',['albums',0,1,'sort:'+sort,'tags:ajlysiq']);
    const count=Number(first.count);
    if(!Number.isSafeInteger(count)||count<1)return null;
    let end=count;
    for(let page=0;page<10&&end>0;page++){
        const start=Math.max(0,end-DISCOVERY_PAGE_SIZE);
        const result=await rpc('0',['albums',start,end-start,'sort:'+sort,'tags:ajlysiq']);
        const matches=(result.albums_loop||[]).map(a=>indexForAlbumId(a.id))
            .filter(i=>i>=0&&albums[i]&&(!playingAlbumId||String(albums[i][6])!==String(playingAlbumId)));
        if(matches.length)return matches[Math.floor(Math.random()*matches.length)];
        end=start;
    }
    return null;
}
async function discoverAlbum(mode){
    if(discoveryBusy||randomAnimating||orderBusy||libraryRefreshing||!totalAlbums)return;
    closeDiscoveryMenu();
    if(catalogueSource!=='library'){
        setConnection('Album rediscovery currently supports your local LMS library',true);
        return;
    }
    const sortModes=mode==='forgotten'?['recentlyplayed']:mode==='rarely'?['playcount']:
        mode==='surprise'?(Math.random()<.5?['recentlyplayed','playcount']:['playcount','recentlyplayed']):[];
    if(!sortModes.length)return;
    discoveryBusy=true;updateBusyState();
    const generation=catalogueGeneration,connection=connectionGeneration,expectedPlayer=playerId;
    try{
        let index=null;
        setConnection('Finding an overlooked album…',true);
        for(const sort of sortModes){index=await chooseDiscoveryAlbum(sort);if(index!==null)break}
        if(index===null){setConnection('No eligible albums found in the available listening history',true);return}
        if(generation!==catalogueGeneration||connection!==connectionGeneration||expectedPlayer!==playerId)return;
        followingNowPlaying=false;cancelFollowAnimation();
        discoveryHoverSuspended=true;hoveredAlbumIndex=-1;lastSelected=-1;
        updateMeta(true);
        const arrived=await scrollToAlbumIndex(index);
        if(arrived&&generation===catalogueGeneration&&connection===connectionGeneration&&expectedPlayer===playerId){
            // Selection only: never send a playback or playlist command.
            pinnedRequest++;openFrontPreview(albums[index],index);target=nearestPositionForIndex(index);schedule();
            noteUserActivity();
            setConnection('Rediscovered: '+albums[index][0]+' — '+albums[index][1],true);
        }
    }catch(error){
        console.warn('Album rediscovery failed',error);
        if(connection===connectionGeneration)setConnection('Album discovery unavailable from LMS',false);
    }finally{
        discoveryBusy=false;updateBusyState();
    }
}
discoveryMenu.querySelectorAll('[data-discover]').forEach(button=>{
    button.onclick=()=>discoverAlbum(button.dataset.discover);
});
async function playRandomAlbum(){
    if(!playerId||randomAnimating||orderBusy||libraryRefreshing||!totalAlbums)return;
    stopFollowing();randomAnimating=true;randomPlay.classList.add('is-busy');updateBusyState();
    const connection=connectionGeneration,expectedPlayer=playerId;
    try{
        let index=Math.floor(Math.random()*totalAlbums);
        if(totalAlbums>1&&index===selectedIndex())index=modulo(index+1+Math.floor(Math.random()*(totalAlbums-1)),totalAlbums);
        await fetchBatch(Math.floor(index/PAGE_SIZE));
        if(connection!==connectionGeneration||expectedPlayer!==playerId)return;
        const album=albums[index];if(!album)throw Error('Album unavailable');
        const destination=shelfPosition(nearestPositionForIndex(index)),distance=Math.abs(destination-position);
        randomAnimationFrom=position;randomAnimationTo=destination;
        randomAnimationDuration=Math.min(RANDOM_SCROLL_MAX_MS,Math.max(450,250+distance*45));
        randomAnimationStart=performance.now();target=destination;lastSelected=-1;schedule();
        const arrived=await new Promise(resolve=>{
            const check=()=>{
                if(connection!==connectionGeneration||expectedPlayer!==playerId){resolve(false);return}
                if(Math.abs(destination-position)<.015){position=target=destination;resolve(true);return}
                requestAnimationFrame(check);
            };check();
        });
        if(arrived){await loadAlbum(album);prefetchAround(index)}
    }catch(_){if(connection===connectionGeneration){setConnection('Random album could not be played',false);scheduleReconnect()}}
    finally{
        if(connection===connectionGeneration){
            randomAnimating=false;randomAnimationDuration=0;randomPlay.classList.remove('is-busy');
            if(expectedPlayer!==playerId)target=Math.round(position);
            updateBusyState();schedule();if(libraryRefreshPending)handleLibraryEvent();
        }
    }
}
function formatTime(seconds){const v=Math.max(0,Math.floor(Number(seconds)||0));return Math.floor(v/60)+':'+String(v%60).padStart(2,'0')}function currentPlaybackTime(){const elapsed=playing?(performance.now()-statusUpdatedAt)/1000:0;return trackDuration?Math.min(trackDuration,playbackSeconds+elapsed):playbackSeconds+elapsed}function updateProgressDisplay(){const line=meta.querySelector('.bf-now-track'),text=line?.querySelector('.bf-now-track-text'),fill=meta.querySelector('.bf-progress-fill');if(!line)return;const current=currentPlaybackTime(),prefix=line.dataset.prefix||'',value=prefix+(trackDuration?' · '+formatTime(current)+' / '+formatTime(trackDuration):'');if(text)text.textContent=value;else line.textContent=value;if(fill)fill.style.width=trackDuration?Math.min(100,current/trackDuration*100)+'%':'0'}
function updateMeta(force=false){
    root.dataset.externalPlayback=String(hasPlaybackAlbum()&&playingSource==='external');
    const selected=selectedIndex();
    if(stage.classList.contains('bf-shelf-active')&&selected!==renderedWindowAnchor)renderAlbums();
    const playingIndex=hasPlaybackAlbum()?playingCarouselIndex():-1;
    const previewIndex=!frontPreview.hidden&&frontPreviewAlbum?indexForAlbumId(frontPreviewAlbum[6]):-1;
    const displayIndex=hoveredAlbumIndex>=0?hoveredAlbumIndex:playingIndex>=0?playingIndex:previewIndex;
    updateFrontPlaybackButton();
    play.setAttribute('aria-label',playing?'Pause player':'Resume player');
    play.innerHTML='<span aria-hidden="true">'+(playing?'❚❚':'▶')+'</span>';
    if(!force&&displayIndex===lastSelected)return;
    lastSelected=displayIndex;
    const album=albums[displayIndex]||(hoveredAlbumIndex<0&&hasPlaybackAlbum()&&nowAlbumTitle?[nowAlbumTitle,nowAlbumArtist||'Unknown artist','','','','',playingAlbumId||'remote-now-playing']:null);
    nodes.forEach(n=>n.el.setAttribute('aria-selected',n.index===displayIndex?'true':'false'));
    if(!album){meta.replaceChildren();return}
    const title=document.createElement('strong');title.textContent=album[0];
    const detail=document.createElement('span');
    detail.textContent=(String(album[0]||'').trim()&&String(album[1]||'').trim()?' — ':'')+String(album[1]||'').trim();
    const heading=document.createElement('div');heading.className='bf-album-detail';heading.append(title,detail);
    const content=[heading];
    const showingNowPlaying=hasPlaybackAlbum()&&hoveredAlbumIndex<0&&!!nowAlbumTitle;
    const differentLibrary=showingNowPlaying&&['library','spotify'].includes(playingSource)&&playingSource!==catalogueSource;
    if(showingNowPlaying&&nowTrackTitle){
        const now=document.createElement('span');now.className='bf-now-track';
        // Keep compilation album artist in the heading; only add a distinct
        // track performer to the now-playing line when metadata supplies one.
        const artist=String(nowTrackArtist||'').trim(),albumArtist=String(album[1]||'').trim();
        const differentArtist=!!artist&&artist.toLocaleLowerCase()!==albumArtist.toLocaleLowerCase();
        now.dataset.prefix=(nowTrackNumber?'Track '+nowTrackNumber+' · ':'')+nowTrackTitle+(differentArtist?' — '+artist:'');
        const nowText=document.createElement('span');nowText.className='bf-now-track-text';
        if(differentLibrary){
            const source=document.createElement('span');
            source.className='bf-now-source-icon';
            source.setAttribute('role','img');
            source.setAttribute('aria-label',playingSource==='spotify'?'Playing from Spotify':'Playing from LMS Library');
            source.title=source.getAttribute('aria-label');
            source.innerHTML=playingSource==='spotify'?'<svg class="bf-spotify-logo" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="12" fill="#1ED760"/><path d="M17.45 17.27a.75.75 0 0 1-1.03.25c-2.82-1.72-6.37-2.11-10.55-1.16a.75.75 0 1 1-.33-1.46c4.57-1.04 8.5-.59 11.66 1.34.35.21.46.67.25 1.03Zm1.47-3.27a.94.94 0 0 1-1.29.31c-3.23-1.98-8.16-2.55-11.98-1.4a.94.94 0 1 1-.54-1.8c4.37-1.32 9.8-.68 13.5 1.59.44.27.58.85.31 1.3Zm.13-3.4C15.17 8.3 8.77 8.08 5.06 9.2a1.13 1.13 0 1 1-.65-2.16c4.26-1.29 11.33-1.03 15.79 1.61a1.13 1.13 0 0 1-1.15 1.95Z" fill="#000"/></svg>':'▤';
            now.append(source);
        }
        now.append(nowText);
        content.push(now);
        if(trackDuration>0){
            const progress=document.createElement('div');progress.className='bf-progress';
            const fill=document.createElement('div');fill.className='bf-progress-fill';progress.append(fill);content.push(progress);
        }
    }
    meta.replaceChildren(...content);updateProgressDisplay();
}
function draw(){if(raf){cancelAnimationFrame(raf);raf=0}target=shelfPosition(target);position=shelfPosition(position);if(!dragging){const error=target-position;if(followAnimation){const animation=followAnimation,p=clamp((performance.now()-animation.start)/animation.duration,0,1);position=animation.from+(animation.to-animation.from)*(1-Math.pow(1-p,3));if(p>=1){position=target=animation.to;followAnimation=null;animation.resolve(true)}}else if(randomAnimating&&randomAnimationDuration>0){const p=clamp((performance.now()-randomAnimationStart)/randomAnimationDuration,0,1),e=1-Math.pow(1-p,3);position=shelfPosition(randomAnimationFrom+(randomAnimationTo-randomAnimationFrom)*e);if(p>=1)position=target}else{position+=error*.135;if(Math.abs(error)<.0004)position=target}}updateShelfWindow();updateMeta();prefetchAround(selectedIndex());prefetchCoverWindow(boundedShelf()?selectedIndex():modulo(Math.round(target),totalAlbums));syncShelfDom();fastNavigator.render();if(coverOpening||followAnimation||dragging||Math.abs(target-position)>.0004)raf=requestAnimationFrame(draw);else raf=0}function schedule(){if(!raf)raf=requestAnimationFrame(draw)}
// Chain momentum across quick flicks. Wheel and touch have independent history.
let lastFlickVelocity=0,lastFlickAt=-Infinity;
let dragStartedAt=0,dragSamples=[];
const swipeNavigation=createSwipeNavigationDetector();
let lastWheelAt=-Infinity,lastWheelDirection=0,wheelStreak=0,wheelBurstDistance=0;
let lastShelfScrollAt=-Infinity;
function shelfIsScrolling(){return dragging&&moved||!!followAnimation||randomAnimating||Math.abs(target-position)>.04||performance.now()-lastShelfScrollAt<160}
// A direct shelf gesture dismisses the navigator and keeps it suppressed
// for this uninterrupted browsing sequence. Another session can trigger it
// after the user has paused for 2.2 seconds.
let dismissBrowsingAt=-Infinity,suppressNavigatorUntilBrowseIdle=false;
function directShelfBrowsing(now){
    if(now-dismissBrowsingAt>2200)suppressNavigatorUntilBrowseIdle=false;
    dismissBrowsingAt=now;
    if(fastNavigator.visible()){
        fastNavigator.hide();swipeNavigation.reset();
        suppressNavigatorUntilBrowseIdle=true;
    }
    return suppressNavigatorUntilBrowseIdle;
}
function scrollShelfWheel(e){
    if(randomAnimating)return;
    lastFlickVelocity=0;e.preventDefault();finishCoverOpening();
    const now=performance.now();
    const suppressed=directShelfBrowsing(now);
    lastShelfScrollAt=now;followingNowPlaying=false;cancelFollowAnimation();
    const delta=Math.abs(e.deltaX)>Math.abs(e.deltaY)?e.deltaX:e.deltaY;
    const direction=Math.sign(delta),sameDirection=direction===lastWheelDirection;
    const continuous=sameDirection&&now-lastWheelAt<650;
    wheelStreak=continuous&&Math.abs(delta)>=65?Math.min(16,wheelStreak+1):Math.abs(delta)>=65?1:0;
    wheelBurstDistance=continuous?wheelBurstDistance+Math.abs(delta):Math.abs(delta);
    lastWheelAt=now;lastWheelDirection=direction;
    const adjusted=acceleratedWheel(delta,{total:totalAlbums,streak:wheelStreak});
    target=position=shelfPosition(position+adjusted*.0028);
    if(!suppressed&&shouldRevealForWheel({streak:wheelStreak,distance:wheelBurstDistance,total:totalAlbums}))showFastNavigation();
    draw();clearTimeout(wheelTimer);
    wheelTimer=boundedShelf()?0:setTimeout(()=>{target=snapShelfPosition(position);schedule()},110);
}
// Shared pointer physics for shelf spines and the enlarged closed cover.
function beginShelfDrag(event,pressedIndex=null,captureTarget=stage){
    if(randomAnimating)return false;
    finishCoverOpening();
    clearTimeout(wheelTimer);wheelTimer=0;
    dragging=true;moved=false;pressedAlbumIndex=pressedIndex;
    startX=lastX=event.clientX;startPosition=position;target=position;
    lastTime=performance.now();pointerVelocity=0;
    dragStartedAt=lastTime;dragSamples=[{x:startX,t:lastTime}];
    stage.classList.add('is-dragging');
    captureTarget?.setPointerCapture(event.pointerId);
    schedule();
    return true;
}
function moveShelfDrag(event,closePreviewOnMove=true){
    if(!dragging)return;
    const now=performance.now(),dx=event.clientX-startX;
    if(Math.abs(dx)>6){
        directShelfBrowsing(now);
        moved=true;lastShelfScrollAt=now;
        // Both the stage and open-cover drag surfaces scroll without closing
        // the open album; the boolean is kept for existing gesture callers.
        followingNowPlaying=false;cancelFollowAnimation();
    }
    position=shelfPosition(shelfIndexAt(shelfSpace(startPosition)-dx/(boundedShelf()?finiteShelfLayout().scrollPitch:175)));target=position;
    dragSamples.push({x:event.clientX,t:now});
    while(dragSamples.length>2&&now-dragSamples[0].t>115)dragSamples.shift();
    const oldest=dragSamples[0];
    pointerVelocity=(event.clientX-oldest.x)/Math.max(1,now-oldest.t);
    lastX=event.clientX;lastTime=now;
}
function finishShelfDrag(cancelled=false){
    if(!dragging)return;
    dragging=false;stage.classList.remove('is-dragging');
    if(cancelled){target=snapShelfPosition(position);lastFlickVelocity=0;swipeNavigation.reset()}
    else if(moved){
        const now=performance.now(),elapsed=now-lastFlickAt;
        const duration=now-dragStartedAt,distance=Math.abs(lastX-startX);
        const averageVelocity=(lastX-startX)/Math.max(1,lastTime-dragStartedAt);
        // Don't mistake a noisy final pointer event for a deliberately fast
        // gesture, or lose a fast flick because the final event was delayed.
        const direction=Math.sign(lastX-startX);
        const velocity=Math.sign(pointerVelocity)===direction?
            direction*Math.max(Math.abs(pointerVelocity),Math.abs(averageVelocity)*.75):
            averageVelocity*.75;
        const flick=acceleratedFlick(velocity,{
            previousVelocity:lastFlickVelocity,elapsed,total:totalAlbums,
            enabled:duration<850
        });
        target=snapShelfPosition(position-flick);
        if(!suppressNavigatorUntilBrowseIdle&&swipeNavigation.record({distance,duration,velocity,now,direction}))
            showFastNavigation();
        else if(suppressNavigatorUntilBrowseIdle)swipeNavigation.reset();
        lastFlickVelocity=duration<850&&Math.abs(velocity)>=.55?velocity:0;
        lastFlickAt=now;
    }
    pressedAlbumIndex=null;schedule();
}
// The navigator changes shelf position only. It does not open or play CDs.
let latestFastNavRequest=0;
const fastNavigator=createFastNavigator(root,{
    state:()=>({
        total:Math.max(0,totalAlbums-(externalShelfPosition>=0?1:0)),
        circular:!boundedShelf(),
        finiteBounds:boundedShelf()?finiteShelfBounds():null,
        position:boundedShelf()?shelfPosition(position):null,
        indexForPosition:value=>{
            const slot=Math.round(shelfPosition(value));
            return Math.max(0,slot-(externalShelfPosition>=0&&slot>externalShelfPosition?1:0));
        },
        index:Math.max(0,selectedIndex()-(externalShelfPosition>=0&&selectedIndex()>externalShelfPosition?1:0)),
        mode:orderMode,
        album:albums[selectedIndex()],
        albumAt:index=>albums[catalogueSlot(index)]
    }),
    onActivity:()=>{noteUserActivity();lastFlickVelocity=0;},
    jump:async(index,final,token,finitePosition=null)=>{
        latestFastNavRequest=token;
        if(orderBusy||libraryRefreshing||randomAnimating||!totalAlbums)return;
        const generation=catalogueGeneration,source=catalogueSource;
        const slot=catalogueSlot(index);
        if(slot<0||slot>=totalAlbums)return;
        followingNowPlaying=false;cancelFollowAnimation();pinnedRequest++;
        const destination=finitePosition!==null&&boundedShelf()
            ?shelfPosition(finitePosition):nearestPositionForIndex(slot);
        // During input: track the finger instantly and render only the
        // existing pooled shelf window. Final release loads the target page.
        target=position=shelfPosition(destination);
        lastShelfScrollAt=performance.now();
        draw();
        if(!final)return;
        if(source==='library'&&liveCatalogue){
            await fetchBatch(Math.floor(index/PAGE_SIZE));
            if(token!==latestFastNavRequest||generation!==catalogueGeneration||source!==catalogueSource)return;
        }
        target=finitePosition!==null&&boundedShelf()
            ?shelfPosition(finitePosition):snapShelfPosition(nearestPositionForIndex(slot));
        schedule();
    },
    jumpLetter:letter=>{
        if(orderMode==='artistAlbum'||orderMode==='album'||orderMode==='artistYear')void jumpToLetter(letter);
    }
});
// The navigator is a shelf-only control. A closing animation can be
// interrupted by layout/scrolling, so enforce an immediate completed close
// immediately before showing it, for both Demo Mode and normal browsing.
// Keep playback untouched; suppress automatic Now Playing cover restoration
// while the scrubber is visible.
function showFastNavigation(options){
    followingNowPlaying=false;cancelFollowAnimation();pinnedRequest++;
    finishCoverOpening();
    void closeFrontPreview(true,false);
    if(!frontPreview.hidden)return false;
    fastNavigator.show(options);
    return fastNavigator.visible();
}
function resetFastNavigationOnAlbumSelection(){
    // A real CD selection cancels the overlay AND any accumulated gesture
    // history, including an outstanding scrub completion that could steal
    // the selection after an asynchronous album-page fetch.
    fastNavigator.hide();
    swipeNavigation.reset();
    lastWheelAt=-Infinity;lastWheelDirection=0;wheelStreak=0;wheelBurstDistance=0;
    lastFlickVelocity=0;lastFlickAt=-Infinity;
    latestFastNavRequest++;
    suppressNavigatorUntilBrowseIdle=false;dismissBrowsingAt=-Infinity;
}
stage.addEventListener('pointerdown',event=>{
    const pressed=event.target.closest('.bf-album');
    // Dismiss immediately on physical press, not after the open animation.
    // Do not reset on every normal swipe: those need consecutive gestures.
    if(pressed&&fastNavigator.visible())resetFastNavigationOnAlbumSelection();
    beginShelfDrag(event,pressed?Number(pressed.dataset.index):null,stage);
});
stage.addEventListener('pointermove',event=>moveShelfDrag(event));
stage.addEventListener('pointerup',()=>finishShelfDrag(false));
stage.addEventListener('pointercancel',()=>finishShelfDrag(true));stage.addEventListener('wheel',scrollShelfWheel,{passive:false});frontPreview.addEventListener('wheel',scrollShelfWheel,{passive:false});root.addEventListener('pointerdown',noteUserActivity,{capture:true});root.addEventListener('wheel',noteUserActivity,{capture:true,passive:true});document.addEventListener('keydown',e=>{noteUserActivity();if(e.key==='Escape'&&!searchOverlay.hidden){closeSearch();return}const typing=e.target.matches?.('input,select,textarea,[contenteditable="true"]')||!!root.querySelector('.bf-settings-overlay:not([hidden])')||!trackOverlay.hidden||!albumMenu.hidden||!orderMenu.hidden;if(e.key==='Escape'&&fastNavigator.visible()){fastNavigator.hide();return}if(!typing&&e.key.toLowerCase()==='n'&&!e.ctrlKey&&!e.altKey&&!e.metaKey&&!randomAnimating&&searchOverlay.hidden){e.preventDefault();showFastNavigation();return}if(!typing&&e.key==='/'){e.preventDefault();openSearch();return}if(typing||randomAnimating||!searchOverlay.hidden)return;if(e.key==='ArrowLeft'||e.key==='ArrowRight'){e.preventDefault();browseWithArrow(e.key==='ArrowRight'?1:-1)}});powerButton.onclick=togglePlayerPower;searchOpen.onclick=openSearch;searchClose.onclick=closeSearch;searchOverlay.onclick=e=>{if(e.target===searchOverlay)closeSearch()};searchInput.oninput=()=>{clearTimeout(searchTimer);searchTimer=setTimeout(()=>runSearch(searchInput.value),250)};randomPlay.onclick=()=>{if(suppressRandomClick){suppressRandomClick=false;return}if(!discoveryMenu.hidden){closeDiscoveryMenu();return}playRandomAlbum()};play.onclick=togglePlayback;playerSelect.addEventListener('change',()=>{setPlayerPower(null);cancelFollowAnimation();pinnedRequest++;playing=false;paused=false;playingAlbumId=null;closeFrontPreview();updateMeta(true);playerId=playerSelect.value;clearSourceBrowseHold();sourceFollowAttempt='';sourceFollowAttemptAt=-Infinity;setPlayerPower(null);try{localStorage.setItem('albumBrowserPlayer',playerId)}catch(_){}updateBusyState();refreshStatus();cometd.start(playerId)});new ResizeObserver(()=>{if(nodes.length){draw();scheduleCatalogueLayout()}}).observe(root);window.addEventListener('pagehide',()=>{clearTimeout(newAlbumToastTimer);clearSourceBrowseHold();cometd.stop();cancelFollowAnimation();clearInterval(progressTimer);clearTimeout(idleTimer);clearTimeout(frontTimer);clearTimeout(reconnectTimer)});
async function connectLyrion(){if(connecting)return;connecting=true;const connection=connectionGeneration;try{const result=await rpc('0',['players',0,100]),players=(result.players_loop||[]).filter(p=>String(p.connected)!=='0');if(connection!==connectionGeneration)return;playerSelect.replaceChildren();for(const p of players){const o=document.createElement('option');o.value=p.playerid;o.textContent=p.name||p.playerid;playerSelect.append(o)}let remembered='';try{remembered=localStorage.getItem('albumBrowserPlayer')||''}catch(_){}const selected=players.find(p=>p.playerid===remembered)||players.find(p=>String(p.isplaying)==='1')||players[0];if(playerId!==(selected?.playerid||''))resetQueuePosition();playerId=selected?.playerid||'';setPlayerPower(null);if(playerId)playerSelect.value=playerId;playerSelect.disabled=!players.length;updateBusyState();if(root.classList.contains('is-starting'))setConnection('Checking available music sources…',true);await checkSpottyAvailability();if(connection!==connectionGeneration)return;if(catalogueSource==='spotify')await loadSpotifyCatalogue();else await loadInitialCatalogue();if(connection!==connectionGeneration)return;const status=await getStatus();if(connection!==connectionGeneration)return;await selectStartupAlbum(status);if(connection!==connectionGeneration)return;await followPlayingSource();if(connection!==connectionGeneration)return;resetReconnect();armIdleReturn();cometd.start(playerId);clearInterval(progressTimer);progressTimer=setInterval(updateProgressDisplay,500)}catch(error){if(connection!==connectionGeneration)return;console.warn(error);cometd.stop();root.dataset.liveUpdates='false';emitStatus();if(!liveCatalogue){albums=demoAlbums.slice();totalAlbums=libraryAlbumCount=albums.length;position=target=Math.floor(Math.random()*albums.length);renderAlbums();draw();root.classList.remove('is-starting');root.dataset.ready='true';playerSelect.innerHTML='<option>Demo mode</option>'}playing=false;paused=false;playingAlbumId=null;closeFrontPreview();updateMeta(true);root.classList.remove('is-starting');root.dataset.ready='true';playerId='';resetQueuePosition();playerSelect.disabled=true;updateBusyState();setConnection('Lyrion Music Server unavailable',false);scheduleReconnect()}finally{if(connection===connectionGeneration)connecting=false}}
orderToggle.onclick=()=>orderMenu.hidden?openOrderMenu():closeOrderMenu();orderMenu.querySelectorAll('[data-order]').forEach(button=>button.onclick=()=>{closeOrderMenu();setDisplayOrder(button.dataset.order).catch(error=>{setConnection(error.message||'Could not change album order',false)}).finally(()=>{if(libraryRefreshPending)handleLibraryEvent()})});updateOrderToggle();
previousTrack.onclick=()=>skipTrack(-1);nextTrack.onclick=()=>skipTrack(1);
let focusClickIndex=null,focusClickX=0,focusClickY=0;
stage.addEventListener('pointerdown',event=>{
    focusClickIndex=null;
    if(shelfIsScrolling()||event.button!==0)return;
    const element=event.target.closest('.bf-album');
    if(!element)return;
    focusClickIndex=Number(element.dataset.index);
    focusClickX=event.clientX;focusClickY=event.clientY;
},true);
stage.addEventListener('pointerup',event=>{
    const index=focusClickIndex;
    focusClickIndex=null;
    if(randomAnimating||!Number.isInteger(index))return;
    const album=albums[index],wasClick=!moved&&performance.now()-lastShelfScrollAt>=160&&Math.abs(target-position)<.04&&Math.hypot(event.clientX-focusClickX,event.clientY-focusClickY)<=6;
    if(wasClick&&album){
        resetFastNavigationOnAlbumSelection();
        event.stopImmediatePropagation();dragging=false;moved=true;pressedAlbumIndex=null;
        stage.classList.remove('is-dragging');
        // A deliberate spine click wins over any outstanding Now Playing lookup.
        pinnedRequest++;openFrontPreview(album,index,true);target=nearestPositionForIndex(index);schedule();
    }
},true);
stage.addEventListener('pointercancel',()=>{focusClickIndex=null},true);
sourceButtons.forEach(button=>button.onclick=()=>setCatalogueSource(button.dataset.source,{manual:true}));updateSourceButtons();

// Guided visual showcase: use real UI components, never any Play/Queue RPC.
let demoActive=false,demoSceneGeneration=0,demoOriginalSource='',demoOriginalOrder='';
const demoScenes=[
    {source:'library',fraction:.12,open:false},
    {source:'library',fraction:.32,open:false},
    {source:'library',fraction:.32,open:true},
    {source:'library',fraction:.32,open:true},
    {source:'library',fraction:.32,open:true},
    {source:'library',fraction:.40,open:false,order:'album'},
    {source:'library',fraction:.55,open:false,order:'artistAlbum'},
    {source:'library',fraction:.77,open:false,order:'indexed'},
    {source:'library',fraction:.25,open:false,random:true,order:'artistAlbum'},
    {source:'library',fraction:.25,open:false,discovery:true},
    {source:'library',fraction:.76,open:true,random:true},
    {source:'library',fraction:.76,open:false,search:true},
    {source:'library',fraction:.62,open:false},
    {source:'spotify',fraction:.28,open:true},
    {source:'library',fraction:.68,open:false},
    {source:'library',fraction:.54,open:false,fastNavigation:true},
    {source:'library',fraction:.78,open:true}
];
const demoMode=createDemoMode({
    onActiveChange(value){
        demoActive=value;demoSceneGeneration++;
        if(value){
            demoOriginalSource=catalogueSource;
            demoOriginalOrder=orderMode;
            clearTimeout(idleTimer);idleTimer=0;clearSourceBrowseHold();
            cancelFollowAnimation();pinnedRequest++;
            closeAlbumMenu();closeOrderMenu();closeDiscoveryMenu();closeTrackList();
        }else{
            cancelFollowAnimation();clearSourceBrowseHold();armIdleReturn();
        }
    },
    async prepareStep(step,remote){
        if(!demoActive)throw Error('Demo stopped');
        const scene=demoScenes[step];
        if(!scene)throw Error('Unknown demo scene');
        const desired=remote?.source==='library'||remote?.source==='spotify'?
            remote.source:scene.source==='spotify'&&spottyAvailable===true?'spotify':'library';
        if(desired!==catalogueSource)await setCatalogueSource(desired,{manual:false,demo:true});
        if(!demoActive)throw Error('Demo stopped');
        let index=remote?.album_id!=null?indexForAlbumId(remote.album_id):-1;
        if(index<0&&remote?.album_id&&catalogueSource==='library'&&liveCatalogue)
            index=await locateAlbum(remote.album_id,false);
        if(index<0){
            const valid=albums.map((a,i)=>a?.[13]!=='external'&&a?.[6]!=null?i:-1).filter(i=>i>=0);
            if(!valid.length)throw Error('No albums available for demonstration');
            const pick=scene.random?Math.floor(Math.random()*valid.length):
                Math.round((valid.length-1)*scene.fraction);
            index=valid[pick];
        }
        const album=albums[index];
        if(!album||album[6]==null)throw Error('Demo album unavailable');
        return {source:catalogueSource,album_id:String(album[6])};
    },
    async onStep(step,selection){
        if(!demoActive)return;
        const scene=demoScenes[step],request=demoSceneGeneration,albumId=selection.album_id;
        if(!scene)return;
        // Close previous presentation surfaces before the next animation.
        closeAlbumMenu();closeOrderMenu();closeDiscoveryMenu();closeTrackList();fastNavigator.hide();
        searchOverlay.hidden=true;
        if(scene.order&&scene.order!==orderMode){
            if(liveCatalogue||catalogueSource==='spotify'){
                await setDisplayOrder(scene.order);
            }else{
                // The offline sample shelf has no prepared catalogue API.
                albums=albums.filter(a=>a?.[13]!=='external').slice().sort((a,b)=>
                    (scene.order==='album'?a[0]:a[1]).localeCompare(scene.order==='album'?b[0]:b[1]));
                orderMode=desiredOrderMode=scene.order;
                rebuildAlbumIndex();updateOrderToggle();renderAlbums();draw();
            }
        }
        if(!demoActive||request!==demoSceneGeneration)return;
        let index=indexForAlbumId(albumId);
        if(index<0&&catalogueSource==='library'&&liveCatalogue)index=await locateAlbum(albumId,false);
        if(index<0)return '.bf-stage';
        const album=albums[index];
        if(step===5||step===6||step===7){
            await closeFrontPreview(true,true);
            if(!demoActive||request!==demoSceneGeneration)return;
            await scrollToAlbumIndex(index);
            return '.bf-order-toggle';
        }
        if(step===8){
            await closeFrontPreview(true,true);
            if(!demoActive||request!==demoSceneGeneration)return;
            await scrollToAlbumIndex(index);
            return '.bf-random';
        }
        if(step===9){
            openDiscoveryMenu();
            return discoveryMenu.hidden?'.bf-random':'.bf-discovery-menu';
        }
        if(!scene.open)await closeFrontPreview(true,true);
        if(!demoActive||request!==demoSceneGeneration)return;
        index=indexForAlbumId(albumId);
        if(index<0)return '.bf-stage';
        const arrived=await scrollToAlbumIndex(index);
        if(!demoActive||request!==demoSceneGeneration||!arrived)return;
        if(scene.open)openFrontPreview(albums[index],index,true);
        if(scene.fastNavigation){
            // The previous scene may have left an animated or pinned case.
            // Force the demo onto the closed shelf before revealing the
            // scrubber, then let the guide point to the unobstructed slider.
            if(!showFastNavigation({keepOpen:true}))return '.bf-stage';
            return '.bf-fast-nav-range';
        }
        if(step===3){
            // Read-only LMS/Spotty metadata, never a playback action.
            await showTrackList(albums[index]);
            return '.bf-track-panel';
        }
        if(step===4){
            const box=frontPreview.getBoundingClientRect();
            await openAlbumMenu(albums[index],{clientX:box.left+box.width*.5,clientY:box.top+box.height*.5});
            return '.bf-album-menu';
        }
        if(step===11){
            searchOverlay.hidden=false;searchInput.value='';
            searchStatus.textContent='Search albums or artists, or choose a letter';
            return '.bf-search-open';
        }
        if(step===12||step===14)return '.bf-source-switch';
        if(scene.open)return '.bf-front-case';
        return '.bf-stage .bf-album[data-index="'+index+'"]';
    },
    onStop(){
        fastNavigator.hide();closeAlbumMenu();closeOrderMenu();closeDiscoveryMenu();closeTrackList();searchOverlay.hidden=true;
        // Put the user's own browsing choices back after the visual tour.
        const source=demoOriginalSource,order=demoOriginalOrder;
        if(source&&source!==catalogueSource){
            void setCatalogueSource(source,{manual:false,demo:true})
                .then(()=>{if(order&&order!==orderMode)return setDisplayOrder(order)})
                .catch(error=>console.warn('Could not restore demo browsing source',error));
        }else if(order&&order!==orderMode){
            void setDisplayOrder(order).catch(error=>console.warn('Could not restore album order',error));
        }
    }
});

async function start(){setConnection('Loading Carousel settings…',false);await window.__lyrionLmsConfigReady;await loadRuntimeConfig();setConnection('Checking library status…',false);await seedObservedLibraryRevision();try{catalogueSource=localStorage.getItem('albumBrowserSource')==='spotify'?'spotify':'library'}catch(_){}updateSourceButtons();appStarted=true;setConnection('Connecting to Lyrion Music Server…',false);connectLyrion()}start();
