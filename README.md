# Topological
A topological map editor for creating and editing topological maps commonly used in [ROS](https://www.ros.org/) deployments. 

## Introduction
Topological navigation in robotics is the mapping of paths that robots will use to get from point A to point B. A topological 
map is usually shown in terms of a graph. For further information, try here: http://cs.krisbeevers.com/mapping.html. 
This application is designed for editing existing topological map files in the following formats:

 * TMAP
 * YAML
 * PGM
 
 This is a cross-platform Python application. Pre-packaged versions are available from the 'Releases' section on GitHub.

## Example
Sample files are included in `example/riseholme/` (`riseholme.yaml`, `riseholme.tmap`, and `riseholme.pgm`).

![Topological Map Editor showing the Riseholme example map](example/riseholme_screenshot.png)

## Web Version
A browser-based version is available in `web/` and published via GitHub Pages at **https://kaitaylor.xyz/Topological/**. Everything runs locally in your browser (`.yaml`, `.tmap`, and `.pgm` files are never uploaded).

![Topological Map Editor web version showing the Riseholme example map](example/web_screenshot.png)

## Project Objectives
 * Create a graphical editor for topological maps
 * Work with existing files (tmap, yaml, pgm)
 * Increase efficiency of editing nodes

## Issues
Bug reports can be filed on our GitHub repository's Issues page, or, if you wish, you can fork the repository and submit changes back upstream by creating a pull request. 
 
## License
This program is under the terms of the MIT license. Refer to [LICENSE](LICENSE) for more information.
The example files provided in this repository are provided with a [COPYING](example/riseholme/COPYING) notice. 
