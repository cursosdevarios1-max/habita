use serde::{Deserialize, Serialize};

#[derive(Clone, Copy, Debug, Serialize, Deserialize, PartialEq, Default)]
pub struct P {
    pub x: f64,
    pub y: f64,
}

fn def_t() -> f64 {
    0.12
}
fn def_h() -> f64 {
    2.6
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Wall {
    pub id: String,
    pub a: P,
    pub b: P,
    #[serde(default = "def_t")]
    pub t: f64,
    #[serde(default = "def_h")]
    pub h: f64,
}

/// kind: "door" | "window" | "opening" (vano sin hoja) | "garage"
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Opening {
    pub id: String,
    pub wall: String,
    pub kind: String,
    /// distancia en metros desde `a` del muro hasta el centro del vano
    pub pos: f64,
    pub w: f64,
    #[serde(default)]
    pub h: f64,
    #[serde(default)]
    pub sill: f64,
    #[serde(default)]
    pub flip: bool,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Item {
    pub id: String,
    pub kind: String,
    #[serde(default)]
    pub name: String,
    #[serde(default)]
    pub x: f64,
    #[serde(default)]
    pub y: f64,
    /// grados
    #[serde(default)]
    pub rot: f64,
    pub w: f64,
    pub d: f64,
    #[serde(default)]
    pub h: f64,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Label {
    pub id: String,
    pub x: f64,
    pub y: f64,
    pub name: String,
    #[serde(rename = "type", default)]
    pub kind: String,
}

#[derive(Clone, Debug, Serialize, Deserialize, Default)]
pub struct Plan {
    #[serde(default)]
    pub walls: Vec<Wall>,
    #[serde(default)]
    pub openings: Vec<Opening>,
    #[serde(default)]
    pub items: Vec<Item>,
    #[serde(default)]
    pub labels: Vec<Label>,
    /// rumbo hacia el que mira la parte de arriba del plano, en grados (0 norte, 90 oriente); None si no se sabe
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub north: Option<f64>,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Room {
    pub id: String,
    pub poly: Vec<P>,
    pub area: f64,
    pub cx: f64,
    pub cy: f64,
    pub name: String,
    #[serde(rename = "type")]
    pub kind: String,
}

/// Atributos de comportamiento por tipo de mueble.
pub struct KindInfo {
    pub group: &'static str,
    /// espacio libre recomendado al frente (m)
    pub front: f64,
    /// plano: se puede pisar (tapetes, colchonetas)
    pub flat: bool,
}

pub fn kind_info(k: &str) -> KindInfo {
    let (group, front, flat) = match k {
        "bed_single" | "bed_double" | "bed_queen" | "bed_king" => ("bed", 0.0, false),
        "nightstand" => ("night", 0.0, false),
        "wardrobe" => ("wardrobe", 0.7, false),
        "dresser" => ("dresser", 0.6, false),
        "sofa2" | "sofa3" | "sofa_l" => ("sofa", 0.45, false),
        "armchair" => ("armchair", 0.4, false),
        "coffee_table" => ("coffee", 0.0, false),
        "tv_stand" => ("tv", 0.5, false),
        "bookshelf" => ("shelf", 0.5, false),
        "rug" => ("rug", 0.0, true),
        "plant" => ("plant", 0.0, false),
        "floor_lamp" => ("lamp", 0.0, false),
        "desk" | "gaming_desk" => ("desk", 0.7, false),
        "office_chair" => ("ochair", 0.0, false),
        "dining_table4" | "dining_table6" => ("table", 0.0, false),
        "chair" => ("chair", 0.0, false),
        "counter" => ("counter", 0.6, false),
        "stove" => ("stove", 0.7, false),
        "fridge" => ("fridge", 0.7, false),
        "sink" => ("sink", 0.6, false),
        "island" => ("island", 0.0, false),
        "toilet" => ("toilet", 0.5, false),
        "washbasin" => ("basin", 0.5, false),
        "shower" => ("shower", 0.5, false),
        "bathtub" => ("tub", 0.0, false),
        "yoga_mat" => ("mat", 0.0, true),
        "treadmill" | "exercise_bike" => ("cardio", 0.3, false),
        "weight_bench" => ("bench", 0.0, false),
        "weight_rack" => ("rack", 0.5, false),
        "washer" => ("washer", 0.6, false),
        "car" => ("car", 0.0, false),
        // instalaciones fijas: no estorban ni ocupan piso
        "outlet" => ("outlet", 0.0, true),
        "ceiling_light" => ("ceiling", 0.0, true),
        _ => ("other", 0.0, false),
    };
    KindInfo { group, front, flat }
}

/// contactos y focos: cuentan para la luz y la corriente, no como muebles
pub fn is_fixture(kind: &str) -> bool {
    kind == "outlet" || kind == "ceiling_light"
}

pub fn is_passage(kind: &str) -> bool {
    kind == "door" || kind == "opening" || kind == "garage"
}
