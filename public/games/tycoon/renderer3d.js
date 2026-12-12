/* NIGHT TYCOON — dependency-free WebGL miniature board renderer. */
'use strict';

class Tycoon3D {
    constructor(canvas, labels) {
        this.canvas = canvas;
        this.labels = labels;
        this.ctx = labels.getContext('2d');
        this.gl = canvas.getContext('webgl', { antialias: true, alpha: true });
        if (!this.gl) throw new Error('WebGL unavailable');
        const gl = this.gl;
        const vertex = `
            attribute vec3 position;
            attribute vec3 color;
            uniform vec3 right;
            uniform vec3 up;
            uniform vec3 depth;
            uniform vec2 size;
            uniform vec2 offset;
            varying vec3 tint;
            void main() {
                vec3 p = position - vec3(4.5, 0.0, 4.5);
                gl_Position = vec4(dot(p,right)*size.x + offset.x, dot(p,up)*size.y + offset.y, -dot(p,depth)*0.035, 1.0);
                tint = color;
            }`;
        const fragment = `precision mediump float; varying vec3 tint; void main(){gl_FragColor=vec4(tint,1.0);}`;
        const compile = (type, source) => {
            const s = gl.createShader(type);
            gl.shaderSource(s, source);
            gl.compileShader(s);
            if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
            return s;
        };
        this.program = gl.createProgram();
        gl.attachShader(this.program, compile(gl.VERTEX_SHADER, vertex));
        gl.attachShader(this.program, compile(gl.FRAGMENT_SHADER, fragment));
        gl.linkProgram(this.program);
        if (!gl.getProgramParameter(this.program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(this.program));
        this.buffer = gl.createBuffer();
        this.angle = Math.PI / 4;
        this.pitch = Math.PI / 6;
        this.zoom = 1;
        this.palette = new Map();
        this.vertices = [];
        this.width = 1;
        this.height = 1;
        gl.enable(gl.DEPTH_TEST);
        gl.clearColor(0, 0, 0, 0);
        this.diceValues = [1, 1];
        this.rollingSince = null;
        this.focus = null;
        this.buildEffect = null;
        this.reaction = null;
    }

    resize(width, height, dpr) {
        this.width = width;
        this.height = height;
        this.canvas.width = Math.round(width * dpr);
        this.canvas.height = Math.round(height * dpr);
        this.gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    }

    camera() {
        const a = this.angle, p = this.pitch;
        this.right = [Math.sin(a), 0, -Math.cos(a)];
        this.up = [-Math.cos(a)*Math.sin(p), Math.cos(p), -Math.sin(a)*Math.sin(p)];
        this.depth = [Math.cos(a)*Math.cos(p), Math.sin(p), Math.sin(a)*Math.cos(p)];
        this.unit = Math.min(this.width * .94 / 15.1, this.height * (this.width < 760 ? .54 : .81) / 7.6) * this.zoom;
        this.cx = this.width / 2;
        this.cy = this.height * (this.width < 760 ? .34 : .45);
        // Subtle camera tracking keeps the whole board visible.
        if (this.focus && this.width >= 760) {
            const [x, z] = this.focus;
            this.cx -= ((x - 4.5) * this.right[0] + (z - 4.5) * this.right[2]) * this.unit * .055;
            this.cy += ((x - 4.5) * this.up[0] + (z - 4.5) * this.up[2]) * this.unit * .055;
        }
    }

    project(x, y, z) {
        const q = [x - 4.5, y, z - 4.5];
        const dot = (a, b) => a[0]*b[0] + a[1]*b[1] + a[2]*b[2];
        return [this.cx + dot(q, this.right)*this.unit, this.cy - dot(q, this.up)*this.unit];
    }

    rgb(hex) {
        if (!this.palette.has(hex)) {
            let s = hex.replace('#', '');
            if (s.length === 3) s = [...s].map(c => c+c).join('');
            this.palette.set(hex, [0,2,4].map(i => parseInt(s.slice(i,i+2),16)/255));
        }
        return this.palette.get(hex);
    }

    triangle(a, b, c, color) {
        const u = b.map((v,i) => v-a[i]), v = c.map((v,i) => v-a[i]);
        const n = [u[1]*v[2]-u[2]*v[1], u[2]*v[0]-u[0]*v[2], u[0]*v[1]-u[1]*v[0]];
        const length = Math.hypot(...n) || 1;
        const light = Math.max(0, (n[0]*-.42+n[1]*.85+n[2]*.32)/length);
        const rgb = this.rgb(color).map(v => v * (.72 + light*.28));
        for (const point of [a,b,c]) this.vertices.push(...point,...rgb);
    }

    quad(a,b,c,d,color) {
        this.triangle(a,b,c,color);
        this.triangle(a,c,d,color);
    }

    box(x,y,z,w,h,d,color) {
        const a=[x,y,z], b=[x+w,y,z], c=[x+w,y,z+d], e=[x,y,z+d];
        const f=[x,y+h,z], g=[x+w,y+h,z], k=[x+w,y+h,z+d], l=[x,y+h,z+d];
        this.quad(f,l,k,g,color);
        this.quad(a,b,g,f,color);
        this.quad(b,c,k,g,color);
        this.quad(c,e,l,k,color);
        this.quad(e,a,f,l,color);
        this.quad(a,e,c,b,color);
    }

    cylinder(x,y,z,r1,r2,h,color,segments=16) {
        for(let i=0;i<segments;i++) {
            const a=i*2*Math.PI/segments, b=(i+1)*2*Math.PI/segments;
            const p=[x+Math.cos(a)*r1,y,z+Math.sin(a)*r1];
            const q=[x+Math.cos(b)*r1,y,z+Math.sin(b)*r1];
            const u=[x+Math.cos(a)*r2,y+h,z+Math.sin(a)*r2];
            const v=[x+Math.cos(b)*r2,y+h,z+Math.sin(b)*r2];
            this.quad(p,u,v,q,color);
            this.triangle([x,y+h,z],v,u,color);
            this.triangle([x,y,z],p,q,color);
        }
    }

    sphere(x,y,z,rx,ry,rz,color) {
        const p=(a,b)=>[x+rx*Math.sin(a)*Math.cos(b),y+ry*Math.cos(a),z+rz*Math.sin(a)*Math.sin(b)];
        for(let i=0;i<8;i++) for(let j=0;j<12;j++) {
            const a=i*Math.PI/8,b=(i+1)*Math.PI/8,c=j*Math.PI/6,d=(j+1)*Math.PI/6;
            this.quad(p(a,c),p(a,d),p(b,d),p(b,c),color);
        }
    }

    // Rounded island layers are real meshes, not a background illustration.
    islandLayer(x, z, w, d, radius, bottom, top, color) {
        const points = [];
        for (const [cx, cz, start] of [[x+w-radius,z+d-radius,0],[x+radius,z+d-radius,90],[x+radius,z+radius,180],[x+w-radius,z+radius,270]]) {
            for (let j=0; j<=8; j++) {
                const a=(start+j*90/8)*Math.PI/180;
                points.push([cx+Math.cos(a)*radius,cz+Math.sin(a)*radius]);
            }
        }
        for (let i=0;i<points.length;i++) {
            const [a,b]=points[i], [c,d]=points[(i+1)%points.length];
            this.triangle([x+w/2,top,z+w/2],[c,top,d],[a,top,b],color);
            this.quad([a,bottom,b],[a,top,b],[c,top,d],[c,bottom,d],color);
        }
    }

    palm(x,z,y=.075,scale=1) {
        this.cylinder(x,y,z,.055*scale,.032*scale,.47*scale,'#a87548',9);
        for(let i=0;i<7;i++) {
            const a=i*Math.PI*2/7;
            const dx=Math.cos(a)*scale,dz=Math.sin(a)*scale;
            const base=[x,y+.48*scale,z];
            const mid=[x+dx*.19,y+.55*scale,z+dz*.19];
            const tip=[x+dx*.38,y+.39*scale,z+dz*.38];
            const left=[mid[0]-dz*.085,mid[1]-.035*scale,mid[2]+dx*.085];
            const right=[mid[0]+dz*.085,mid[1]-.035*scale,mid[2]-dx*.085];
            this.quad(base,left,tip,mid,i%2?'#3aaf73':'#5ccf7b');
            this.quad(base,mid,tip,right,'#2f9865');
        }
        this.sphere(x,y+.46*scale,z,.06*scale,.06*scale,.06*scale,'#9e6941');
    }

    shadow(x,z,r,y=.077) {
        // Opaque, soft-colored contact decal avoids requiring a shadow map.
        this.cylinder(x,y,z,r,r,.002,'#80b76f',24);
    }

    landmark(x,z,kind) {
        if(kind===0) {
            // Clock tower and a pair of colorful townhouses.
            this.shadow(x,z,.48);
            this.house(x-.43,z-.20,.30,.40,'#ec8b56');
            this.house(x+.13,z-.24,.32,.48,'#5f9cde');
            this.box(x-.10,.08,z-.13,.22,.78,.24,'#ffe6aa');
            this.cylinder(x+.01,.86,z-.01,.19,.035,.23,'#d67b55',4);
            this.box(x-.055,.63,z+.115,.13,.13,.015,'#fffaf0');
            this.box(x-.001,.65,z+.132,.018,.08,.01,'#5c6470');
            this.box(x-.001,.69,z+.132,.045,.014,.01,'#5c6470');
        } else {
            this.shadow(x,z,.46);
            this.house(x-.39,z-.22,.34,.50,'#b39ce2');
            this.house(x+.05,z-.15,.38,.66,'#ef9669');
            this.cylinder(x+.24,.74,z+.04,.19,.045,.20,'#f8c35a',6);
        }
    }

    // Transform only the geometry added by a particular object.
    scaleMesh(start, x, y, z, sx, sy, sz) {
        for (let i = start; i < this.vertices.length; i += 6) {
            this.vertices[i] = x + (this.vertices[i] - x) * sx;
            this.vertices[i + 1] = y + (this.vertices[i + 1] - y) * sy;
            this.vertices[i + 2] = z + (this.vertices[i + 2] - z) * sz;
        }
    }

    cityLandmark(x, z, name) {
        if (!['Paris','Tokyo','London','Rome','Singapore','Kuala Lumpur','Seoul','Bangkok','New York','Chicago'].includes(name)) return;
        const y = .08;
        const stone = '#f7e3b7';
        this.cylinder(x, y, z, .16, .16, .025, '#e4d7ad', 12);
        if (name === 'Paris' || name === 'Tokyo') {
            const color = name === 'Paris' ? '#a98762' : '#e75a48';
            for (const dx of [-.10, .10]) for (const dz of [-.10, .10]) {
                this.cylinder(x + dx, y + .02, z + dz, .035, .022, .15, color, 6);
            }
            this.box(x-.12,y+.16,z-.12,.24,.045,.24,color);
            this.cylinder(x,y+.20,z,.09,.025,.28,color,4);
            this.box(x-.05,y+.29,z-.05,.10,.025,.10,'#fff1d5');
            this.cylinder(x,y+.48,z,.027,0,.10,color,6);
        } else if (name === 'London') {
            this.box(x-.09,y,z-.09,.18,.38,.18,stone);
            this.box(x-.105,y+.28,z-.105,.21,.09,.21,'#bd9e72');
            this.box(x-.052,y+.30,z+.106,.104,.055,.009,'#fffdf4');
            this.box(x+.106,y+.30,z-.052,.009,.055,.104,'#fffdf4');
            this.cylinder(x,y+.38,z,.14,0,.16,'#537c79',4);
        } else if (name === 'Rome') {
            this.cylinder(x,y+.02,z,.15,.15,.055,stone,16);
            for(let i=0;i<10;i++) {
                const a=i*Math.PI/5;
                this.cylinder(x+Math.cos(a)*.12,y+.07,z+Math.sin(a)*.12,.025,.025,.17,'#e7bc89',6);
            }
            this.cylinder(x,y+.24,z,.15,.15,.035,stone,16);
        } else if (name === 'Singapore' || name === 'Kuala Lumpur') {
            for(const dx of [-.09,.09]) {
                this.box(x+dx-.055,y,z-.06,.11,.36,.12,'#8ec9d7');
                for(let h=.10;h<.35;h+=.075) this.box(x+dx-.058,y+h,z-.063,.116,.018,.126,'#d8f3f1');
                this.cylinder(x+dx,y+.36,z,.052,.012,.11,'#dce9df',6);
            }
            this.box(x-.15,y+.23,z-.045,.30,.045,.09,'#f8df9e');
        } else if (name === 'Seoul' || name === 'Bangkok') {
            this.box(x-.12,y+.025,z-.10,.24,.12,.20,stone);
            this.cylinder(x,y+.145,z,.18,.075,.10,name==='Seoul'?'#3a8d87':'#f2b84f',4);
            this.box(x-.06,y+.24,z-.06,.12,.09,.12,'#f6dfb4');
            this.cylinder(x,y+.33,z,.10,0,.14,name==='Seoul'?'#3a8d87':'#d99b38',4);
        } else if (name === 'New York' || name === 'Chicago') {
            this.box(x-.09,y,z-.09,.18,.35,.18,'#80aac8');
            this.box(x-.065,y+.35,z-.065,.13,.13,.13,'#bdcddd');
            this.cylinder(x,y+.48,z,.025,0,.10,'#d8e1df',6);
            for(let h=.08;h<.34;h+=.065) this.box(x-.07,y+h,z+.091,.14,.025,.01,'#e4f5f9');
        }
    }

    sailboat(x, z, drift) {
        const y = -.53;
        x += drift;
        this.box(x-.20,y,z-.075,.40,.09,.15,'#e6a56c');
        this.cylinder(x,y+.09,z,.018,.018,.43,'#96714f',8);
        this.triangle([x,y+.48,z],[x,y+.12,z],[x-.30,y+.12,z],'#fff8e5');
        this.triangle([x,y+.47,z+.004],[x-.30,y+.12,z+.004],[x,y+.12,z+.004],'#fff8e5');
        this.triangle([x+.025,y+.40,z],[x+.25,y+.12,z],[x+.025,y+.12,z],'#f7b651');
        this.triangle([x+.025,y+.40,z+.004],[x+.025,y+.12,z+.004],[x+.25,y+.12,z+.004],'#f7b651');
    }

    die(x,z,value,angle,phase) {
        const before=this.vertices.length;
        const half=.24;
        this.box(-half,-half,-half,half*2,half*2,half*2,'#fffaf0');
        const dots=[[],[4],[0,8],[0,4,8],[0,2,6,8],[0,2,4,6,8],[0,2,3,5,6,8]];
        const sides=[1,2,3,4,5,6].filter(v=>v!==value&&v!==7-value);
        const faces=[['y',1,value],['y',-1,7-value],['x',1,sides[0]],['x',-1,7-sides[0]],['z',1,sides.find(v=>v!==sides[0]&&v!==7-sides[0])]];
        faces.push(['z',-1,7-faces[4][2]]);
        for(const [axis,sign,n] of faces) {
            for(const i of dots[n]) {
                const u=(i%3-1)*.125,v=(Math.floor(i/3)-1)*.125;
                const point=(a,b)=>axis==='y'?[u+a,sign*(half+.002),v+b]:axis==='x'?[sign*(half+.002),u+a,v+b]:[u+a,v+b,sign*(half+.002)];
                for(let j=0;j<12;j++) {
                    const a=j*Math.PI/6,b=(j+1)*Math.PI/6;
                    this.triangle(point(0,0),point(.037*Math.cos(a),.037*Math.sin(a)),point(.037*Math.cos(b),.037*Math.sin(b)),'#c73948');
                }
            }
        }
        const spin=phase===null?0:phase*13;
        const lift=phase===null?0:Math.abs(Math.sin(phase*12))*.32;
        for(let i=before;i<this.vertices.length;i+=6) {
            let [a,b,c]=this.vertices.slice(i,i+3);
            const ny=b*Math.cos(spin)-c*Math.sin(spin),nz=b*Math.sin(spin)+c*Math.cos(spin);
            b=ny;c=nz;
            this.vertices[i]=x+a*Math.cos(angle+spin*.55)-c*Math.sin(angle+spin*.55);
            this.vertices[i+1]=.34+lift+b;
            this.vertices[i+2]=z+a*Math.sin(angle+spin*.55)+c*Math.cos(angle+spin*.55);
        }
    }

    tree(x,z) {
        this.cylinder(x,.07,z,.045,.035,.31,'#98734b',8);
        this.sphere(x,.42,z,.21,.24,.21,'#3c9d5d');
        this.sphere(x-.08,.53,z+.04,.16,.19,.16,'#63c678');
    }

    fountain(x,z) {
        this.cylinder(x,.07,z,.42,.42,.10,'#f4ebd7',24);
        this.cylinder(x,.17,z,.34,.34,.025,'#58bde2',24);
        this.cylinder(x,.19,z,.07,.045,.22,'#dff4f2');
        this.sphere(x,.44,z,.065,.075,.065,'#c4efff');
    }

    house(x,z,w,h,color) {
        this.box(x,.08,z,w,h,w,'#fff0d3');
        this.box(x-.025,.08+h,z-.025,w+.05,.055,w+.05,color);
        this.box(x+w*.35,.08,z+w+.003,w*.27,.12,.012,'#8d6550');
        for(let y=.24;y<h+.04;y+=.15) {
            this.box(x+w*.13,y,z+w+.004,w*.20,.08,.012,'#75b5d5');
            this.box(x+w*.66,y,z+w+.004,w*.20,.08,.012,'#75b5d5');
            this.box(x+w+.004,y,z+w*.24,.012,.08,w*.22,'#75b5d5');
        }
    }

    token(player,index,avatar,moving,tileXY,active) {
        if(player.out) return;
        let [x,z]=tileXY(player.pos), lift=0;
        if(moving?.player===index) {
            const t=moving.progress;
            x=moving.from[0]+(moving.to[0]-moving.from[0])*t;
            z=moving.from[1]+(moving.to[1]-moving.from[1])*t;
            lift=Math.sin(t*Math.PI)*.23;
        }
        x+=.32+(index%2)*.29; z+=.36+Math.floor(index/2)*.29;
        this.cylinder(x,.075,z,.135,.135,.035,active?'#fff3a3':player.color);
        const reaction = this.reaction && this.reaction.player === index ? Math.max(0, 1-(performance.now()-this.reaction.start)/900) : 0;
        lift += reaction * Math.abs(Math.sin(reaction * Math.PI * 3)) * .18;
        const y=.11+lift;
        const meshStart = this.vertices.length;
        const fur={'🦉':'#a67b54','🦊':'#eb883d','🐼':'#f7f6f1','🐱':'#f2b66a','🐸':'#80ce65','🐻':'#b7835c'}[avatar]||'#f4cb9a';
        this.sphere(x,y+.13,z,.10,.14,.09,player.color);
        for (const sign of [-1,1]) {
            this.sphere(x+sign*.12,y+.13,z,.046,.082,.047,fur);
            this.sphere(x+sign*.06,y+.028,z+.035,.056,.038,.071,fur);
        }
        this.sphere(x,y+.14,z+.067,.066,.082,.028,'#fff0d3');
        this.sphere(x,y+.31,z,.15,.14,.13,fur);
        const dx=this.depth[0], dz=this.depth[2], rx=this.right[0], rz=this.right[2];
        for(const sign of [-1,1]) {
            const ex=x+rx*.066*sign+dx*.12, ez=z+rz*.066*sign+dz*.12;
            this.sphere(ex,y+.34,ez,.035,.039,.035,avatar==='🐼'?'#303842':'#fffdf2');
            this.sphere(ex+dx*.028,y+.34,ez+dz*.028,.017,.021,.017,'#293745');
            const ear=avatar==='🐼'?'#303842':fur;
            this.sphere(x+rx*.105*sign,y+.43,z+rz*.105*sign,.055,avatar==='🦊'||avatar==='🐱'?.085:.054,.05,ear);
        }
        this.sphere(x+dx*.15,y+.28,z+dz*.15,.035,.027,.035,avatar==='🦉'?'#efae37':'#775147');
        if(avatar==='🦊'||avatar==='🐱') this.sphere(x-.10,y+.08,z-.10,.065,.06,.14,fur);
        if(avatar==='🐸') {
            this.sphere(x+rx*.085,y+.44,z+rz*.085,.055,.055,.055,fur);
            this.sphere(x-rx*.085,y+.44,z-rz*.085,.055,.055,.055,fur);
        }
        this.scaleMesh(meshStart,x,y,z,1.18,1.24,1.18);
        if(active) this.cylinder(x,y+.68,z,0,.085,.14,'#ffd346',8);
    }

    render(game, moving, avatars, tileXY, hover, started) {
        this.focus = moving && this.followCamera ? [moving.from[0]+(moving.to[0]-moving.from[0])*moving.progress, moving.from[1]+(moving.to[1]-moving.from[1])*moving.progress] : null;
        this.camera();
        this.vertices=[];
        const special={start:'#c3e8af',island:'#96dbe4',expo:'#e9b7e0',travel:'#b5d5f8',chance:'#fbe2a1',tax:'#ddd8cb'};
        this.islandLayer(-.83,-.83,10.66,10.66,1.0,-.65,-.51,'#9ddbd0');
        this.islandLayer(-.65,-.65,10.30,10.30,.75,-.51,-.34,'#f6d398');
        this.islandLayer(-.39,-.39,9.78,9.78,.43,-.34,-.15,'#c69c6a');
        this.islandLayer(-.25,-.25,9.50,9.50,.25,-.15,0,'#a8d67b');
        this.sailboat(-1.30,5.6,Math.sin(performance.now()/4000)*.14);
        this.sailboat(10.1,2.7,Math.cos(performance.now()/4500)*.14);
        this.box(1,0,1,7,.025,7,'#a5d878');
        this.box(1.15,.025,1.15,6.7,.025,6.7,'#e9deb8');
        this.box(1.43,.05,1.43,6.14,.025,6.14,'#99ce73');
        for(const [x,z] of [[1.8,2],[2,1.8],[7.2,2],[7,1.8],[1.8,7],[2,7.2],[7,7.2],[7.2,7]]) this.tree(x,z);
        // Small plazas occupy the two sides of the center lawn.
        for(const [x,z,k] of [[6.25,2.75,0],[2.75,6.25,1]]) {
            this.cylinder(x,.075,z,.67,.67,.012,'#f0dcb2',24);
            this.landmark(x,z,k);
        }
        this.fountain(2.6,2.6); this.fountain(6.4,6.4);
        for(const [x,z] of [[1.65,3.3],[3.3,1.65],[7.35,5.7],[5.7,7.35]]) this.palm(x,z);
        // Two real dice on the central plaza; face values follow the rules engine.
        this.cylinder(3.45,.075,3.45,.72,.72,.015,'#f1e2bf',32);
        if(started) {
            const elapsed=this.rollingSince===null?null:(performance.now()-this.rollingSince)/1000;
            this.die(3.13,3.64,this.diceValues[0],.17,elapsed);
            this.die(3.76,3.25,this.diceValues[1],-.25,elapsed);
        }
        const polygons=[], labels=[];
        const targets=game.targets();
        game.tiles.forEach((tile,i)=>{
            const [x,z]=tileXY(i), property=game.property(tile);
            const active=i===hover||(game.turn===localSeat&&targets.includes(i));
            this.box(x+.025,0,z+.025,.95,.065,.95,active?'#fff4ba':property?'#fff9e8':special[tile.type]||'#ffffff');
            polygons[i]=[[x+.025,z+.025],[x+.975,z+.025],[x+.975,z+.975],[x+.025,z+.975]].map(([a,b])=>this.project(a,.066,b));
            // Place the colored stripe along the outer edge, buildings away from the label.
            let bx=x+.5,bz=z+.5,lx=x+.5,lz=z+.5;
            const side=Math.floor(i/8);
            if(side===0){bz=z+.77;lz=z+.24;}
            if(side===1){bx=x+.23;lx=x+.76;}
            if(side===2){bz=z+.23;lz=z+.76;}
            if(side===3){bx=x+.77;lx=x+.24;}
            if(property){
                if(side%2===0)this.box(x+.05,.065,bz-.12,.90,.012,.24,tile.color);
                else this.box(bx-.12,.065,z+.05,.24,.012,.90,tile.color);
                if(tile.owner>=0){
                    const buildStart = this.vertices.length;
                    const color=game.players[tile.owner].color;
                    this.cylinder(bx,.08,bz,.18,.18,.04,color);
                    if(tile.type==='resort'){
                        this.palm(bx,bz,.12,.76);
                    }else if(tile.level===4){this.house(bx-.19,bz-.19,.38,.70,color);}
                    else if(tile.level){
                        for(let j=0;j<tile.level;j++)this.house(bx-.18+(j%2)*.19,bz-.14+Math.floor(j/2)*.19,.17,.22+j*.06,color);
                    }else{this.cylinder(bx,.12,bz,.045,.045,.18,color);}
                    if (this.buildEffect?.tile === i) {
                        const t = Math.min(1,(performance.now()-this.buildEffect.start)/650);
                        this.scaleMesh(buildStart,bx,.08,bz,1,Math.max(.06,1-Math.pow(1-t,3)),1);
                    }
                }else if(tile.type==='resort'){
                    this.palm(bx,bz,.08,.64);
                }else{
                    this.cityLandmark(bx,bz,tile.name);
                }
            }else if(i%8===0){
                this.cylinder(bx,.07,bz,.21,.19,.09,'#f7f7e9');
                if(tile.type==='island'){this.tree(bx,bz);}
                else if(tile.type==='expo'){this.cylinder(bx,.16,bz,.16,.06,.27,'#d681bf');}
                else if(tile.type==='travel'){this.box(bx-.16,.16,bz-.045,.32,.07,.09,'#3b9ed6');this.box(bx-.045,.16,bz-.19,.09,.07,.38,'#f7ffff');}
                else{this.box(bx-.13,.16,bz-.13,.26,.18,.26,'#59b76c');}
            }
            labels.push({tile,x:lx,z:lz,property,amount:property?(tile.owner>=0?game.rent(tile):tile.price):null,star:tile.festival||game.expo===i});
        });
        game.players.forEach((p,i)=>this.token(p,i,avatars[i],moving,tileXY,started&&game.turn===i&&game.phase!=='finished'));
        const gl=this.gl;
        gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
        gl.useProgram(this.program);
        gl.bindBuffer(gl.ARRAY_BUFFER,this.buffer);
        gl.bufferData(gl.ARRAY_BUFFER,new Float32Array(this.vertices),gl.DYNAMIC_DRAW);
        for(const [name,offset] of [['position',0],['color',12]]){
            const loc=gl.getAttribLocation(this.program,name);
            gl.enableVertexAttribArray(loc);
            gl.vertexAttribPointer(loc,3,gl.FLOAT,false,24,offset);
        }
        for(const name of ['right','up','depth'])gl.uniform3fv(gl.getUniformLocation(this.program,name),this[name]);
        gl.uniform2f(gl.getUniformLocation(this.program,'size'),2*this.unit/this.width,2*this.unit/this.height);
        gl.uniform2f(gl.getUniformLocation(this.program,'offset'),2*this.cx/this.width-1,1-2*this.cy/this.height);
        gl.drawArrays(gl.TRIANGLES,0,this.vertices.length/6);
        const ctx=this.ctx;
        ctx.clearRect(0,0,this.width,this.height);
        ctx.textAlign='center'; ctx.textBaseline='middle';
        for(const l of labels){
            const [sx,sy]=this.project(l.x,.085,l.z);
            const font=Math.max(8,Math.min(13,this.unit*.16));
            ctx.font=`800 ${font}px Arial`;
            ctx.strokeStyle='#ffffff';ctx.lineWidth=3;ctx.lineJoin='round';ctx.fillStyle='#294758';
            const name=l.tile.name.toUpperCase();
            ctx.strokeText(name,sx,sy-4,this.unit*.91);ctx.fillText(name,sx,sy-4,this.unit*.91);
            if(l.property){ctx.font=`700 ${Math.max(8,font-1)}px Arial`;ctx.fillStyle='#386743';const amount='$'+l.amount+'K'+(l.star?' ★':'');ctx.strokeText(amount,sx,sy+font-3);ctx.fillText(amount,sx,sy+font-3);}
        }
        return polygons;
    }
}
